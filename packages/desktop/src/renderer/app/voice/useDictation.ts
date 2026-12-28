import { useCallback, useEffect, useRef, useState } from "react";
import { newId, SOUND, type Bilingual } from "@cocoon/shared";
import { ClientError, client } from "../../client/store.js";
import { voiceWords } from "../../i18n/voice.js";
import { openMicrophone } from "./sound.js";

/** Once the microphone is closed, how long one waits for an answer before the field is given back. */
const LAST_WORDS_MS = 15_000;

type Word = keyof typeof voiceWords.en;
const both = (key: Word): Bilingual => ({ en: voiceWords.en[key], fr: voiceWords.fr[key] });

/** Why nothing was written, and what one can do about it. */
export function reasonOf(error: unknown): Bilingual {
  if (error instanceof ClientError) return error.words;
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError") return both("notAllowed");
  return both(name === "NotFoundError" ? "noMicrophone" : "failed");
}

interface Dictation {
  /** All that was said so far; its end may still change. */
  onWords: (text: string) => void;
  onTrouble: (why: Bilingual) => void;
  /** `whole`: the last words are there. If not, nothing more will come. */
  onEnd: (whole: boolean) => void;
}

/** The one that is open: there is one microphone, for the message field and for the document. */
let open: { stop: () => void; over: Promise<void> } | null = null;

/** The microphone is wanted elsewhere: the words being said are finished first. */
export async function endDictation(): Promise<void> {
  open?.stop();
  await open?.over;
}

/** One speaks, and the words come every two seconds. `ending`: the microphone is closed, the last words are on their way. */
export function useDictation(told: Dictation) {
  const [state, setState] = useState<"off" | "opening" | "on" | "ending">("off");
  const latest = useRef(told);
  latest.current = told;
  const now = useRef<{ stop: () => void; giveUp: () => void; drop: () => void } | null>(null);
  /** The bars read it at each frame, without drawing the field again. */
  const level = useRef(0);

  const start = useCallback(async () => {
    if (now.current) return;
    const id = newId("v");
    let number = 0;
    let dropped = false;
    let closing = false;
    let ended = () => {};
    const over = new Promise<void>((done) => { ended = done; });
    const calls = new AbortController();
    let sound: { stop: () => void } | null = null;
    let limit: ReturnType<typeof setTimeout> | undefined;
    // One after the other: each answer holds the words of all the parts before it.
    let line = Promise.resolve();
    const drop = () => {
      if (dropped) return;
      dropped = true;
      now.current = null;
      ended();
      clearTimeout(limit);
      sound?.stop();
      level.current = 0;
    };
    const forget = () => {
      if (dropped) return;
      drop();
      calls.abort();
      void client().dropDictation(id).catch(() => undefined);
    };
    const giveUp = (why?: Bilingual) => {
      if (dropped) return;
      forget();
      setState("off");
      latest.current.onEnd(false);
      if (why) latest.current.onTrouble(why);
    };
    const fail = (error: unknown) => giveUp(reasonOf(error));
    const waitForLast = () => {
      clearTimeout(limit);
      limit = setTimeout(() => giveUp(both("late")), LAST_WORDS_MS);
    };
    const onPart = (wav: Blob, last: boolean) => {
      if (dropped) return;
      const part = number;
      number += 1;
      line = line.then(async () => {
        if (dropped) return;
        const { text } = await client().dictate(id, part, last, wav, calls.signal);
        if (dropped) return;
        if (closing) waitForLast();
        latest.current.onWords(text);
        if (!last) return;
        drop();
        setState("off");
        latest.current.onEnd(true);
      }).catch(fail);
    };
    const stop = () => {
      if (!sound || closing) return;
      closing = true;
      waitForLast();
      setState("ending");
      sound.stop();
      level.current = 0;
    };
    now.current = { stop, giveUp: () => giveUp(), drop: forget };
    setState("opening");
    // Pressed in the other place while one speaks in this one: the first keeps its words, then this one begins.
    const other = open;
    open = { stop: () => (sound ? stop() : giveUp()), over };
    other?.stop();
    await other?.over;
    if (dropped) return;
    try {
      const opened = await openMicrophone({
        part: SOUND.dictationPart, onPart, onLevel: (loud) => { level.current = loud; },
        onLost: () => {
          latest.current.onTrouble(both("lost"));
          stop();
        },
      });
      // One left while the system was still asking.
      if (dropped) return opened.stop();
      sound = opened;
      setState("on");
      limit = setTimeout(() => {
        latest.current.onTrouble(both("longest"));
        stop();
      }, SOUND.longestDictation * 1000);
    } catch (error) {
      fail(error);
    }
  }, []);

  const stop = useCallback(() => now.current?.stop(), []);
  /** The field is given back at once, with the words already there. */
  const giveUp = useCallback(() => now.current?.giveUp(), []);
  // Where one goes, the microphone does not follow. The words already written stay.
  useEffect(() => () => now.current?.drop(), []);
  return { state, level, start, stop, giveUp };
}
