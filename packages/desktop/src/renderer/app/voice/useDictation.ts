import { useCallback, useEffect, useRef, useState } from "react";
import { newId, SOUND, type Bilingual } from "@cocoon/shared";
import { ClientError, client } from "../../client/store.js";
import { voiceWords } from "../../i18n/voice.js";
import { openMicrophone } from "./sound.js";

type Word = keyof typeof voiceWords.en;
const both = (key: Word): Bilingual => ({ en: voiceWords.en[key], fr: voiceWords.fr[key] });

/** Why nothing was written, and what one can do about it. */
function reasonOf(error: unknown): Bilingual {
  if (error instanceof ClientError) return error.words;
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError") return both("notAllowed");
  return both(name === "NotFoundError" ? "noMicrophone" : "failed");
}

interface Dictation {
  /** All that was said so far; its end may still change. */
  onWords: (text: string) => void;
  onTrouble: (why: Bilingual) => void;
  /** The last words are there, or nothing more will come. */
  onEnd: () => void;
}

/** One speaks, and the words come every two seconds. `ending`: the microphone is closed, the last words are on their way. */
export function useDictation(told: Dictation) {
  const [state, setState] = useState<"off" | "opening" | "on" | "ending">("off");
  const latest = useRef(told);
  latest.current = told;
  const now = useRef<{ stop: () => void; drop: () => void } | null>(null);
  /** The bars read it at each frame, without drawing the field again. */
  const level = useRef(0);

  const start = useCallback(async () => {
    if (now.current) return;
    const id = newId("v");
    let number = 0;
    let dropped = false;
    let sound: { stop: () => void } | null = null;
    let limit: ReturnType<typeof setTimeout> | undefined;
    // One after the other: each answer holds the words of all the parts before it.
    let line = Promise.resolve();
    const drop = () => {
      if (dropped) return;
      dropped = true;
      now.current = null;
      clearTimeout(limit);
      sound?.stop();
      level.current = 0;
    };
    const fail = (error: unknown) => {
      if (dropped) return;
      drop();
      void client().dropDictation(id).catch(() => undefined);
      setState("off");
      latest.current.onTrouble(reasonOf(error));
      latest.current.onEnd();
    };
    const onPart = (wav: Blob, last: boolean) => {
      if (dropped) return;
      const part = number;
      number += 1;
      line = line.then(async () => {
        if (dropped) return;
        const { text } = await client().dictate(id, part, last, wav);
        if (dropped) return;
        latest.current.onWords(text);
        if (!last) return;
        drop();
        setState("off");
        latest.current.onEnd();
      }).catch(fail);
    };
    const stop = () => {
      if (!sound) return;
      clearTimeout(limit);
      setState("ending");
      sound.stop();
      level.current = 0;
    };
    now.current = {
      stop,
      drop: () => {
        if (dropped) return;
        drop();
        void client().dropDictation(id).catch(() => undefined);
      },
    };
    setState("opening");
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
  // Where one goes, the microphone does not follow. The words already written stay.
  useEffect(() => () => now.current?.drop(), []);
  return { state, level, start, stop };
}
