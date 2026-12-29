import { newId, SOUND, type Recording, type Spoken } from "@cocoon/shared";
import { diskFull, GatewayError, isDiskFull, type Bus, type RecordingsPort, type SessionsPort, type Vault } from "@cocoon/gateway";
import type { Read } from "./dictation.js";
import { createKept, samplesIn, second, type Meeting } from "./kept.js";
import { CUTTABLE, cutIn, isSilent, samplesOf, wavOf } from "./sound.js";
import type { Turn } from "./speakers/index.js";

/** A part comes every ten seconds: after this long without one, the window is gone or the computer slept. */
const LEFT_MS = 30_000;
/** The thread of the sound gives a little more than was asked. */
const SPARE_S = 2;
const LINES_AT_ONCE = 500;
const LONGEST_LISTENED = 600;
const MOST_TYPED = 2_000;

interface Open extends Meeting {
  /** One reading at a time. */
  reading: boolean;
  gone: AbortController;
  silence?: NodeJS.Timeout;
  /** When the last part came. */
  at: number;
}

type Kept = ReturnType<typeof createKept>;
/** Writes it down and tells the windows. Its conversation is in use: it is not old, whatever its last message says. */
type Change = (one: Open, values: Partial<Recording>) => Recording;

interface RecordingsDeps {
  vault: Vault;
  bus: Bus;
  sessions: Pick<SessionsPort, "get" | "used">;
  read: Read;
  /** Who speaks when, in a sound of `total` samples. */
  tellApart(total: number, sound: (from: number, to: number) => Int16Array, signal: AbortSignal): Promise<Turn[]>;
  /** Throws while the files of the voice are not there, or while somebody speaks in a box. */
  assertFree(): void;
  /** The microphone opens. */
  onOpen(): void;
  /** Whether the disk has room for a good while of sound. */
  hasRoom(): boolean;
  leftMs?: number;
}

const gone = (): GatewayError => new GatewayError("not_found", { en: "This meeting is gone.", fr: "Cette réunion n’existe plus." });
const unreadable = (): GatewayError => new GatewayError("bad_request", { en: "This sound could not be read.", fr: "Ce son n’a pas pu être lu." });
const notOpen = (): GatewayError => new GatewayError("bad_request", { en: "This meeting is not being recorded.", fr: "Cette réunion n’est pas en cours d’enregistrement." });
const tooLong = (): GatewayError => new GatewayError("too_large", { en: "This is as long as a meeting can be.", fr: "C’est la durée la plus longue d’une réunion." });
const taken = (): GatewayError => new GatewayError("busy", { en: "A meeting is already being recorded.", fr: "Une réunion est déjà en cours d’enregistrement." });
const noSound = (): GatewayError => new GatewayError("not_found", { en: "The sound of this meeting was deleted.", fr: "Le son de cette réunion a été supprimé." });

/** Each line with the voice that speaks most in it; none where nobody was told apart. From 1, in the order of the lines. */
function withVoices(lines: Spoken[], turns: Turn[]): Spoken[] {
  const names: number[] = [];
  return lines.map(({ speaker: _old, ...line }) => {
    const shares = new Map<number, number>();
    for (const { from, to, speaker } of turns) {
      const share = Math.min(to, line.to) - Math.max(from, line.from);
      if (share > 0) shares.set(speaker, (shares.get(speaker) ?? 0) + share);
    }
    const [most] = [...shares].sort((a, b) => b[1] - a[1]);
    if (!most) return line;
    if (!names.includes(most[0])) names.push(most[0]);
    return { ...line, speaker: names.indexOf(most[0]) + 1 };
  });
}

/** Turns the sound of the disk into words, one piece at a time, then says whose they are. */
function createReading({ bus, read, tellApart }: Pick<RecordingsDeps, "bus" | "read" | "tellApart">, kept: Kept, change: Change): (one: Open) => Promise<void> {
  /** What can be read now: up to a pause while the sound still comes, all of it once it does not. Null: nothing yet. */
  const nextPiece = (one: Open, from: number): Int16Array | null => {
    const end = samplesIn(one);
    const samples = kept.sound(one, from, Math.min(end, from + CUTTABLE));
    const isEnd = from + samples.length === end && one.recording.state !== "recording";
    const cut = cutIn(samples) || (isEnd ? samples.length : 0);
    return cut ? samples.subarray(0, cut) : null;
  };

  /** Turns into words all that can be. One that fails while the sound comes is tried again with the next part. */
  return async (one) => {
    if (one.reading) return;
    one.reading = true;
    const { signal } = one.gone;
    const { id, sessionId } = one.recording;
    const said = kept.words(id);
    try {
      for (let piece = nextPiece(one, said.read); piece; piece = nextPiece(one, said.read)) {
        const text = isSilent(piece) ? "" : (await read(wavOf(piece), signal)).replace(/\s+/g, " ").trim();
        if (signal.aborted) return;
        const line: Spoken = { from: second(said.read), to: second(said.read + piece.length), text };
        said.read += piece.length;
        if (text) said.lines.push(line);
        kept.keepWords(id, said);
        if (!text) continue;
        change(one, { lines: said.lines.length });
        bus.emit({ type: "spoken", sessionId, recordingId: id, at: said.lines.length - 1, lines: [line] });
      }
      if (one.recording.state !== "reading") return;
      // The words are worth as much without a name: a meeting does not fail for that.
      const turns = said.lines.length ? await tellApart(samplesIn(one), (from, to) => kept.sound(one, from, to), signal).catch(() => []) : [];
      if (signal.aborted) return;
      said.lines = withVoices(said.lines, turns);
      kept.keepWords(id, said);
      change(one, { state: "ready", speakers: new Set(said.lines.flatMap(({ speaker }) => speaker ?? [])).size });
    } catch {
      if (!signal.aborted && one.recording.state === "reading") change(one, { state: "failed", reason: "engine" });
    } finally {
      one.reading = false;
    }
  };
}

/** What one asks of a meeting beside its recording: its words, its sound, its names, a note typed meanwhile. */
function asides(kept: Kept, find: (id: string) => Open, change: Change): Pick<RecordingsPort, "get" | "patch" | "sound" | "dropSound" | "lines" | "type"> {
  return {
    get: (id) => find(id).recording,

    patch(id, { title, names }) {
      const one = find(id);
      const named = Object.entries({ ...one.recording.names, ...names }).filter(([, name]) => name);
      return change(one, { ...(title === undefined ? {} : { title }), names: Object.fromEntries(named) });
    },

    sound(id, from, to) {
      const one = find(id);
      if (!one.recording.bytes) throw noSound();
      const end = Math.min(to, from + LONGEST_LISTENED) * SOUND.rate;
      const last = Math.min(Math.round(end), samplesIn(one));
      return wavOf(kept.sound(one, Math.min(Math.round(from * SOUND.rate), last), last));
    },

    dropSound(id) {
      const one = find(id);
      if (one.recording.state !== "ready" && one.recording.state !== "failed") throw notOpen();
      kept.dropSound(one);
      kept.keepWords(id, { ...kept.words(id), read: samplesIn(one) });
      return change(one, { bytes: 0 });
    },

    lines(id, from) {
      find(id);
      const { lines } = kept.words(id);
      return { lines: lines.slice(from, from + LINES_AT_ONCE), total: lines.length };
    },

    type(id, text) {
      const one = find(id);
      const { typed, seconds, state } = one.recording;
      if (typed.length >= MOST_TYPED) throw tooLong();
      const since = state === "recording" ? Math.min((Date.now() - one.at) / 1000, SOUND.meetingPart) : 0;
      return change(one, { typed: [...typed, { at: Math.round((seconds + since) * 10) / 10, text }] });
    },
  };
}

/** Meetings: the sound goes to the disk as it comes, sealed, and is read from there. A slow reading never holds the microphone. */
export function createRecordings({ vault, bus, sessions, read, tellApart, assertFree, onOpen, hasRoom, leftMs = LEFT_MS }: RecordingsDeps) {
  const kept = createKept(vault);
  let known: Map<string, Open> | null = null;
  const open = (one: Meeting): Open => ({ ...one, reading: false, gone: new AbortController(), at: Date.now() });
  const all = (): Map<string, Open> => (known ??= new Map(kept.all().map((one) => [one.recording.id, open(one)])));
  const find = (id: string): Open => {
    const one = all().get(id);
    if (!one) throw gone();
    return one;
  };

  const change: Change = (one, values) => {
    const { reason: _old, ...rest } = one.recording;
    // A reason belongs to its state.
    one.recording = { ...(values.state ? rest : one.recording), ...values };
    kept.keep({ recording: one.recording, sizes: one.sizes });
    sessions.used(one.recording.sessionId);
    bus.emit({ type: "recording", recording: one.recording });
    return one.recording;
  };
  const work = createReading({ bus, read, tellApart }, kept, change);
  const halt = (one: Open, reason?: Recording["reason"]): Recording => {
    clearTimeout(one.silence);
    const recording = change(one, { state: "paused", ...(reason ? { reason } : {}) });
    void work(one);
    return recording;
  };
  const heardFrom = (one: Open): void => {
    clearTimeout(one.silence);
    one.at = Date.now();
    one.silence = setTimeout(() => halt(one, "microphone"), leftMs).unref();
  };

  /** One microphone: while a meeting has it, nobody else does. */
  const assertNone = (): void => {
    if ([...all().values()].some(({ recording }) => recording.state === "recording")) throw taken();
  };
  const assertRoom = (): void => {
    assertNone();
    assertFree();
    if (!hasRoom()) throw diskFull();
  };

  const record = (one: Open): Recording => {
    onOpen();
    heardFrom(one);
    return change(one, { state: "recording" });
  };

  const finish = (id: string): Recording => {
    const one = find(id);
    if (one.recording.state === "ready" || one.recording.state === "reading") return one.recording;
    clearTimeout(one.silence);
    const recording = change(one, { state: "reading" });
    void work(one);
    return recording;
  };

  const remove = (id: string): void => {
    const one = find(id);
    one.gone.abort();
    clearTimeout(one.silence);
    all().delete(id);
    kept.remove(one);
    bus.emit({ type: "recording_deleted", sessionId: one.recording.sessionId, recordingId: id });
  };
  const inSession = (sessionId: string): Open[] => [...all().values()].filter(({ recording }) => recording.sessionId === sessionId);
  bus.on((event) => event.type === "session_deleted" && inSession(event.sessionId).forEach(({ recording }) => remove(recording.id)));

  const port: RecordingsPort = {
    ...asides(kept, find, change),
    of(sessionId) {
      const some = inSession(sessionId);
      // Cocoon ended before the last words: they are found once somebody comes back to them.
      for (const one of some) if (one.recording.state === "reading") void work(one);
      return some.map(({ recording }) => recording).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    },

    begin(sessionId, title) {
      sessions.get(sessionId);
      assertRoom();
      const one = open({
        recording: {
          id: newId("r"), sessionId, title, startedAt: new Date().toISOString(), seconds: 0, bytes: 0, state: "recording", parts: 0, lines: 0, speakers: 0, names: {}, typed: [],
        },
        sizes: [],
      });
      all().set(one.recording.id, one);
      return record(one);
    },

    remove,

    add(id, part, wav) {
      const one = find(id);
      const samples = samplesOf(wav);
      if (!samples || samples.length > (SOUND.meetingPart + SPARE_S) * SOUND.rate) throw unreadable();
      // Sent again by a window that got no answer.
      if (part < one.sizes.length) return one.recording;
      if (one.recording.state !== "recording") throw notOpen();
      if (part > one.sizes.length) throw unreadable();
      if (samplesIn(one) + samples.length > (SOUND.longestMeeting + SPARE_S) * SOUND.rate) {
        finish(id);
        throw tooLong();
      }
      try {
        if (!hasRoom()) throw diskFull();
        kept.addSound(id, part, wav);
      } catch (error) {
        halt(one, "space");
        throw isDiskFull(error) ? diskFull() : error;
      }
      one.sizes.push(samples.length);
      heardFrom(one);
      const count = samplesIn(one);
      const recording = change(one, { parts: one.sizes.length, seconds: second(count), bytes: count * samples.BYTES_PER_ELEMENT });
      void work(one);
      return recording;
    },

    pause(id) {
      const one = find(id);
      return one.recording.state === "recording" ? halt(one) : one.recording;
    },
    resume(id) {
      const one = find(id);
      if (one.recording.state === "recording") return one.recording;
      if (one.recording.state !== "paused") throw notOpen();
      assertRoom();
      return record(one);
    },
    finish,
  };

  return {
    port, assertNone,
    /** What came stays on the disk: a meeting goes on from there. */
    dispose(): void {
      for (const one of known?.values() ?? []) {
        clearTimeout(one.silence);
        one.gone.abort();
      }
    },
  };
}
