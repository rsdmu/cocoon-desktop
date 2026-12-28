import { useSyncExternalStore } from "react";
import { SOUND, type Bilingual, type Recording } from "@cocoon/shared";
import { toast } from "@cocoon/kit";
import { localeNow, toastError } from "../../client/say.js";
import { ClientError, client } from "../../client/store.js";
import { cell, stateCell } from "../../client/state.js";
import { voiceWords } from "../../i18n/voice.js";
import { openMicrophone } from "./sound.js";
import { endDictation, reasonOf } from "./useDictation.js";

/** One waits this long before a part that was not taken is sent again. */
const AGAIN_MS = 2000;
/** Once the microphone is closed, how long one waits for the last parts to be taken. After it, they still leave when they can. */
const LAST_SOUND_MS = 30_000;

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

/** What was heard and not yet taken, by meeting: it is kept here through a pause or a cut link. */
interface Waiting {
  next: number;
  parts: Array<{ number: number; wav: Blob }>;
  sending: Promise<void> | null;
}
const waiting = new Map<string, Waiting>();

const held = (id: string): Recording | undefined => Object.values(stateCell.get().recordings).flat().find((one) => one.id === id);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** In order, each until it is taken. It ends when nothing is left, or when the meeting takes no more sound. */
async function sendAll(id: string, queue: Waiting): Promise<void> {
  while (queue.parts.length) {
    const [{ number, wav }] = queue.parts;
    try {
      const { state } = await client().sendSound(id, number, wav);
      queue.parts.shift();
      if (state !== "recording") return;
    } catch (error) {
      if (error instanceof ClientError && error.code === "not_found") return void waiting.delete(id);
      const now = held(id);
      if (now && now.state !== "recording") return;
      await pause(AGAIN_MS);
    }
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
    void send(live.id);
  };
  let sound: { stop: () => void } | null = null;
  try {
    await endDictation();
    sound = await openMicrophone({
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
    const queue = waiting.get(meeting.id) ?? { next: meeting.parts, parts: [], sending: null };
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

/** All that was heard is taken, then Cocoon is told. A meeting that Cocoon stopped by itself, or that was deleted, stays so. */
async function move(id: string, to: "pause" | "finish"): Promise<void> {
  await Promise.race([send(id), pause(LAST_SOUND_MS)]);
  const one = held(id);
  if (to === "pause" && (!waiting.has(id) || (one && one.state !== "recording"))) return;
  await client().moveRecording(id, to);
  if (to === "finish") waiting.delete(id);
}

/** A meeting whose microphone is already closed. */
export const finishPaused = (id: string): Promise<void> => move(id, "finish").catch(toastError);

/** Closes the microphone at once. */
export async function end(to: "pause" | "finish", why?: keyof typeof voiceWords.en): Promise<void> {
  const now = liveCell.get();
  if (!now || now.ending) return;
  liveCell.set({ ...now, ending: true });
  if (why) toast({ text: both(why)[localeNow()] });
  try {
    await closeSound?.();
    await move(now.id, to);
  } catch (error) {
    toastError(error);
  } finally {
    liveCell.set(null);
  }
}

// Cocoon stopped the meeting, a full disk for example, or it was deleted: the microphone does not stay open for nothing.
stateCell.subscribe(() => {
  const now = liveCell.get();
  if (!now || now.ending) return;
  const list = stateCell.get().recordings[now.sessionId];
  const one = list?.find((each) => each.id === now.id);
  const gone = stateCell.get().app?.sessions.every((each) => each.id !== now.sessionId) || (list && !one);
  if (gone) waiting.delete(now.id);
  if (gone || (one && one.state !== "recording")) void end("pause");
});
