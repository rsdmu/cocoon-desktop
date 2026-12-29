import { useSyncExternalStore } from "react";
import { SOUND, type Bilingual, type Recording } from "@cocoon/shared";
import { toast } from "@cocoon/kit";
import { localeNow, toastError } from "../../client/say.js";
import { ClientError, client } from "../../client/store.js";
import { cell, stateCell } from "../../client/state.js";
import { voiceWords } from "../../i18n/voice.js";
import { onHostCommand } from "../shell/host.js";
import { openMicrophone } from "./sound.js";
import { endDictation, reasonOf } from "./useDictation.js";

/** One waits this long before a part that was not taken is sent again. */
const AGAIN_MS = 2000;
/** Once the microphone is closed, how long the page waits for the last parts. */
const LAST_SOUND_MS = 10_000;
/** Bytes before the sound in a WAV. */
const WAV_HEAD = 44;

/** The meeting whose microphone is open in this window. It goes on from page to page: only the person ends it. */
interface Live {
  id: string;
  sessionId: string;
  /** Seconds of sound, pauses left out. */
  seconds: number;
  /** The microphone is closed, the last part is on its way. */
  ending: boolean;
}
const liveCell = cell<Live | null>(null);
export const useLive = (): Live | null => useSyncExternalStore(liveCell.subscribe, liveCell.get);
/** The bars read it at each frame. */
export const meetingLevel = { current: 0 };

/** What was heard and not yet taken, by meeting: it is kept here through a pause, a cut link or a full disk. */
interface Waiting {
  next: number;
  parts: Array<{ number: number; wav: Blob }>;
  sending: Promise<void> | null;
  moving: { to: "pause" | "finish"; done: Promise<void> } | null;
}
const waiting = new Map<string, Waiting>();

/** Seconds of it, so that the page can say it. */
const unsentCell = cell<Record<string, number>>({});
export const useUnsent = (id: string): number => useSyncExternalStore(unsentCell.subscribe, () => unsentCell.get()[id] ?? 0);
const tellUnsent = (id: string) => {
  const bytes = (waiting.get(id)?.parts ?? []).reduce((sum, { wav }) => sum + wav.size - WAV_HEAD, 0);
  unsentCell.set({ ...unsentCell.get(), [id]: bytes / 2 / SOUND.rate });
};
const forget = (id: string) => {
  waiting.delete(id);
  tellUnsent(id);
};

const held = (id: string): Recording | undefined => Object.values(stateCell.get().recordings).flat().find((one) => one.id === id);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** What the page knows of it: unknown until its conversation was read, and then one tries. */
const takesSound = (id: string) => (held(id)?.state ?? "recording") === "recording";

/** In order. A part leaves the queue only when the meeting counts it. It ends when nothing is left, or when no more sound is taken. */
async function sendAll(id: string, queue: Waiting): Promise<void> {
  while (queue.parts.length && waiting.get(id) === queue) {
    const [{ number, wav }] = queue.parts;
    if (!takesSound(id)) return;
    try {
      const { state, parts } = await client().sendSound(id, number, wav);
      if (parts > number) {
        queue.parts.shift();
        tellUnsent(id);
        continue;
      }
      if (state !== "recording") return;
    } catch (error) {
      if (error instanceof ClientError && error.code === "not_found") return forget(id);
    }
    await pause(AGAIN_MS);
  }
}

function send(id: string): Promise<void> {
  const queue = waiting.get(id);
  if (!queue) return Promise.resolve();
  queue.sending ??= sendAll(id, queue).finally(() => {
    queue.sending = null;
  });
  return queue.sending;
}

/** Closes the microphone; told when the last part is in the queue. */
let closeSound: (() => Promise<void>) | null = null;
let opening = false;

async function listen(meet: () => Promise<Recording>): Promise<Recording | null> {
  if (opening || liveCell.get()) return null;
  opening = true;
  const early: Blob[] = [];
  let live: { id: string; queue: Waiting } | null = null;
  let heard = 0;
  let base = 0;
  let ended = () => {};
  const over = new Promise<void>((done) => { ended = done; });
  const put = (wav: Blob) => {
    if (!live) return void early.push(wav);
    live.queue.parts.push({ number: live.queue.next, wav });
    live.queue.next += 1;
    tellUnsent(live.id);
    void send(live.id);
  };
  let sound: { stop: () => void } | null = null;
  try {
    await endDictation();
    sound = await openMicrophone({
      room: true,
      part: SOUND.meetingPart,
      onPart: (wav, last) => {
        put(wav);
        if (last) ended();
      },
      onLevel: (loud) => {
        meetingLevel.current = loud;
        heard += 0.1;
        const now = liveCell.get();
        const seconds = Math.floor(base + heard);
        if (!now || now.ending || now.seconds === seconds) return;
        liveCell.set({ ...now, seconds });
        if (seconds >= SOUND.longestMeeting) void end("finish", "longestMeeting");
      },
      onLost: () => void end("pause", "meetingLost"),
    });
    const meeting = await meet();
    const queue = waiting.get(meeting.id) ?? { next: meeting.parts, parts: [], sending: null, moving: null };
    waiting.set(meeting.id, queue);
    live = { id: meeting.id, queue };
    base = meeting.seconds;
    const opened = sound;
    closeSound = () => {
      opened.stop();
      meetingLevel.current = 0;
      return over;
    };
    liveCell.set({ id: meeting.id, sessionId: meeting.sessionId, seconds: Math.floor(base + heard), ending: false });
    early.splice(0).forEach(put);
    void send(meeting.id);
    return meeting;
  } catch (error) {
    sound?.stop();
    if (error instanceof ClientError) toastError(error);
    else toast({ text: reasonOf(error)[localeNow()], tone: "danger" });
    return null;
  } finally {
    opening = false;
  }
}

/** The microphone first: if it stays closed, nothing was begun and nothing is left behind. */
export const startMeeting = (title: string, memory: boolean): Promise<Recording | null> =>
  listen(async () => {
    const session = await client().createSession(title, memory ? undefined : { memory: false });
    try {
      return await client().createRecording(session.id, title);
    } catch (error) {
      await client().deleteSession(session.id).catch(() => undefined);
      throw error;
    }
  });

export const goOnWith = (meeting: Recording): Promise<Recording | null> => listen(() => client().moveRecording(meeting.id, "resume"));

const both = (key: keyof typeof voiceWords.en): Bilingual => ({ en: voiceWords.en[key], fr: voiceWords.fr[key] });

/**
 * All that was heard is taken, however long it takes, then Cocoon is told. While something waits, a meeting is not finished:
 * the page says how much. A meeting that Cocoon stopped by itself, or that was deleted, stays so.
 */
async function moveOnce(id: string, to: "pause" | "finish"): Promise<void> {
  const queue = waiting.get(id);
  // Deleted: there is nothing to pause.
  if (to === "pause" && !queue) return;
  // No sound is taken during a pause: what waits needs the meeting to go on for a moment.
  if (to === "finish" && queue?.parts.length && held(id)?.state === "paused") await client().moveRecording(id, "resume");
  await send(id);
  if (queue && waiting.get(id) !== queue) return;
  const one = held(id);
  // Read already, or being read: it takes no more sound, and nothing is left to wait for.
  if (queue?.parts.length && (!one || one.state === "recording" || one.state === "paused")) return;
  if (to === "pause" && one && one.state !== "recording") return;
  await client().moveRecording(id, to);
  if (to === "finish") forget(id);
}

function move(id: string, to: "pause" | "finish"): Promise<void> {
  const queue = waiting.get(id);
  if (!queue) return moveOnce(id, to);
  const before = queue.moving;
  if (before?.to === to) return before.done;
  const now = { to, done: (before ? before.done.catch(() => undefined) : Promise.resolve()).then(() => moveOnce(id, to)).finally(() => {
    if (queue.moving === now) queue.moving = null;
  }) };
  queue.moving = now;
  return now.done;
}

/** A meeting whose microphone is already closed. */
export const finishPaused = (id: string): Promise<void> => move(id, "finish").catch(toastError);
/** The person chose it, having read how much is lost. */
export const finishWithout = (id: string): Promise<void> => {
  forget(id);
  return finishPaused(id);
};

/** Closes the microphone at once. */
export async function end(to: "pause" | "finish", why?: keyof typeof voiceWords.en): Promise<void> {
  const now = liveCell.get();
  if (!now || now.ending) return;
  liveCell.set({ ...now, ending: true });
  if (why) toast({ text: both(why)[localeNow()] });
  try {
    await closeSound?.();
    // The page is given back after a while; the last parts go on leaving, and the meeting ends after them.
    await Promise.race([move(now.id, to), pause(LAST_SOUND_MS)]);
  } catch (error) {
    toastError(error);
  } finally {
    liveCell.set(null);
  }
}

// The window is about to close, and the person said that the meeting may wait.
onHostCommand((command) => void (command === "pauseMeeting" && end("pause")));

// Cocoon stopped the meeting, a full disk for example, or it was deleted: the microphone does not stay open for nothing.
stateCell.subscribe(() => {
  const now = liveCell.get();
  if (!now || now.ending) return;
  const list = stateCell.get().recordings[now.sessionId];
  const one = list?.find((each) => each.id === now.id);
  const gone = stateCell.get().app?.sessions.every((each) => each.id !== now.sessionId) || (list && !one);
  if (gone) forget(now.id);
  if (gone || (one && one.state !== "recording")) void end("pause");
});
