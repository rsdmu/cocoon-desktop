import { useEffect, useRef, useState } from "react";
import type { Bilingual } from "@cocoon/shared";
import { voiceWords } from "../../../i18n/voice.js";
import { useStore } from "../../../client/store.js";
import { useT } from "../../../i18n/index.js";
import { useLive } from "../../voice/recorder.js";
import { useDictation } from "../../voice/useDictation.js";
import { isAtWork } from "../../home/ModelSetup.js";
import { readDraft } from "./drafts.js";
import type { ComposerField } from "./useField.js";

interface SpeakInput {
  key: string;
  words: ComposerField;
  tell: (told: string) => void;
  onTrouble: (why: Bilingual | null) => void;
}

/** One speaks where the caret is; the words around it stay as they were. Nothing is ever sent by itself. */
export function useSpeak({ key, words, tell, onTrouble }: SpeakInput) {
  const t = useT(voiceWords);
  const status = useStore((s) => s.app?.voice?.state);
  const coming = useStore((s) => isAtWork(s.voiceProgress));
  const meetings = useStore((s) => Boolean(s.app?.voice?.meetings));
  const recording = useLive() !== null;
  /** One pressed the microphone while what it needs is not there. */
  const [wanted, setWanted] = useState(false);
  const around = useRef({ before: "", over: "", after: "", said: "" });

  const { state, level, start, stop, giveUp } = useDictation({
    onWords: (text) => {
      const { before, over, after, said } = around.current;
      // While nothing is heard, the field stays as it was.
      if (!text && !said) return;
      const start = before && !/\s$/.test(before) ? " " : "";
      around.current.said = text && `${start}${text}${/^[\p{L}\p{N}]/u.test(after) ? " " : ""}`;
      words.write(`${before}${around.current.said || over}${after}`, before.length + (text ? start.length + text.length : over.length));
    },
    onTrouble,
    onEnd: (whole) => {
      const { before, over, after, said } = around.current;
      words.focus();
      if (said) words.settle(`${before}${over}${after}`, before.length, before.length + over.length, said);
      if (!whole) return tell("");
      if (said) tell(t("written"));
      else onTrouble({ en: voiceWords.en.nothing, fr: voiceWords.fr.nothing });
    },
  });
  useEffect(() => {
    if (state === "on") tell(t("listening"));
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (status !== "ready" || !wanted) return;
    setWanted(false);
    tell(t("ready"));
  }, [status, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    /** Absent: this Cocoon has no voice, it is not the window of the computer, or a meeting has the microphone. */
    has: status !== undefined && !recording,
    /** The first press: what is needed is shown. */
    want: () => setWanted(true),
    ready: status === "ready",
    meetings,
    state, level, stop,
    /** The field belongs to the voice. */
    live: state !== "off",
    setup: status !== undefined && status !== "ready" && (wanted || coming),
    /** Escape: the microphone closes; again, or before it opens, the field comes back at once. */
    leave: state === "on" ? stop : giveUp,
    closeSetup: () => {
      setWanted(false);
      words.focus();
    },
    start: () => {
      onTrouble(null);
      if (status !== "ready") return setWanted(true);
      const { text } = readDraft(key);
      const { selectionStart = text.length, selectionEnd = text.length } = words.field.current ?? {};
      around.current = { before: text.slice(0, selectionStart), over: text.slice(selectionStart, selectionEnd), after: text.slice(selectionEnd), said: "" };
      words.focus();
      void start();
    },
  };
}
