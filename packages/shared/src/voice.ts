import type { ModelSetupProgressEvent } from "./types.js";

/**
 * The one form of sound between a window and Cocoon: a WAV of one channel, 16 bits. It is what the models read, so
 * nothing converts it on the way. A window makes it with an `AudioContext` of this rate, which also opens a sound file.
 */
export const SOUND = {
  rate: 16_000,
  /** Seconds in one part, while a person speaks in the box and while a meeting is recorded. The last part may be shorter. */
  dictationPart: 2,
  meetingPart: 10,
  /** Seconds one may speak in the box, and the length of a meeting or of a sound file. */
  longestDictation: 300,
  longestMeeting: 4 * 3600,
} as const;

/** The two files that turn sound into words and tell the voices apart. They come once, after a yes, and never with the assistant. */
export interface VoiceStatus {
  state: "missing" | "downloading" | "ready";
  /** The whole download, and what of it is already here. */
  bytes: number;
  keptBytes: number;
  /** This Cocoon also records meetings: only then does a window offer one, or read `recordings`. */
  meetings?: boolean;
}

/** Some words, and where they stand in the sound, in seconds from its beginning. */
export interface Spoken {
  from: number;
  to: number;
  /** From 1. Known once the meeting is finished; absent when no voice could be told. */
  speaker?: number;
  text: string;
}

/** One meeting of a conversation, or one sound file. Its lines have an address of their own: they can be thousands. */
export interface Recording {
  id: string;
  sessionId: string;
  title: string;
  startedAt: string;
  /** Of sound kept until now, pauses left out. */
  seconds: number;
  /** What the sound takes on the disk: 0 once the person deleted it. */
  bytes: number;
  /** `paused`: by the person, or because no sound comes any more; it can go on. `reading`: finished, the last words and the voices are being found. */
  state: "recording" | "paused" | "reading" | "ready" | "failed";
  /** Why it is `paused` without the person, or `failed`. What was said before is kept. */
  reason?: "microphone" | "space" | "engine";
  /** The number of the next part expected: a window opened again goes on from there. */
  parts: number;
  /** How many lines there are now. */
  lines: number;
  /** How many voices were told apart: 0 until then. */
  speakers: number;
  /** The names the person gave, by the number of the voice. They hold for this meeting only: no voice is ever recognised. */
  names: Record<number, string>;
  /** What the person typed meanwhile, and at which second. */
  typed: Array<{ at: number; text: string }>;
}

/**
 * Voice, in the windows of this computer only. Every answer is `unsupported` where `AppState.voice` is absent, and
 * `model_missing` while the two files are not there. One microphone: a second dictation or meeting is `busy`.
 *
 *   GET    /api/voice                                          → VoiceStatus
 *   POST   /api/voice/prepare                                  → 202                the download, told by `voice` events
 *   POST   /api/voice/cancel                                   → VoiceStatus        what came is kept for the next time
 *   DELETE /api/voice                                          → VoiceStatus        takes the two files off the disk
 *
 *   POST   /api/voice/dictations/:id?part=N&last=1  WAV        → {text}             `:id` is made by the window, `newId("v")`; parts from 0
 *                                                                                   all that was said since part 0: its end may still change. Never written to the disk
 *   DELETE /api/voice/dictations/:id                           → 204                the person gave up: the sound is dropped
 *
 *   GET    /api/sessions/:id/recordings                        → Recording[]        oldest first
 *   POST   /api/sessions/:id/recordings  {title}               → Recording          for a sound file too: its parts are sent the same way, as fast as they are taken
 *   GET    /api/recordings/:id                                 → Recording
 *   PATCH  /api/recordings/:id           {title?, names?}      → Recording          an empty name takes it back
 *   DELETE /api/recordings/:id                                 → 204
 *   POST   /api/recordings/:id/sound?part=N  WAV               → Recording          the same part again changes nothing: a window that got no answer sends it again
 *                                                                                   a part that is not kept is always an error (no room: `internal`, and `paused` with `space`): the window holds it,
 *                                                                                   and sends it again under the same number after `resume`. `parts` counts only those that are kept
 *   GET    /api/recordings/:id/sound?from=&to=                 → WAV                seconds, ten minutes at most
 *   DELETE /api/recordings/:id/sound                           → Recording          the words stay
 *   GET    /api/recordings/:id/lines?from=N                    → {lines: Spoken[], total}   500 at most
 *   POST   /api/recordings/:id/typed     {text}                → Recording          « Write a note »
 *   POST   /api/recordings/:id/pause | /resume | /finish       → Recording          `finish` again after `failed` tries again
 */
export type VoiceEvent =
  /** `progress`: as for the assistant, with its phases and `why`. */
  | { type: "voice"; status: VoiceStatus; progress: ModelSetupProgressEvent | null }
  | { type: "recording"; recording: Recording }
  | { type: "recording_deleted"; sessionId: string; recordingId: string }
  /** New lines while one records. `at`: the place of the first one; a gap means « read them again ». So does `ready`: the voices are known. */
  | { type: "spoken"; sessionId: string; recordingId: string; at: number; lines: Spoken[] };
