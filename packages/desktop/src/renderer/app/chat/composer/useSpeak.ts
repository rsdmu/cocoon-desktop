import { useEffect, useRef, useState } from "react";
import type { Bilingual } from "@cocoon/shared";
import { voiceWords } from "../../../i18n/voice.js";
import { useStore } from "../../../client/store.js";
import { useT } from "../../../i18n/index.js";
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
  /** One pressed the microphone while what it needs is not there. */
  const [wanted, setWanted] = useState(false);
  const around = useRef({ before: "", after: "" });

  const { state, level, start, stop } = useDictation({
    onWords: (said) => {
      const { before, after } = around.current;
      const now = `${before}${before && said && !/\s$/.test(before) ? " " : ""}${said}`;
      words.write(`${now}${after && said && !/^\s/.test(after) ? " " : ""}${after}`, now.length);
    },
    onTrouble,
    onEnd: () => {
      tell(t("written"));
      words.focus();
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
    /** Absent: this Cocoon has no voice, or it is not the window of the computer. */
    has: status !== undefined,
    state, level, stop,
    /** The field belongs to the voice. */
    live: state !== "off",
    setup: status !== undefined && status !== "ready" && (wanted || coming),
    closeSetup: () => {
      setWanted(false);
      words.focus();
    },
    start: () => {
      onTrouble(null);
      if (status !== "ready") return setWanted(true);
      const { text } = readDraft(key);
      const { selectionStart = text.length, selectionEnd = text.length } = words.field.current ?? {};
      around.current = { before: text.slice(0, selectionStart), after: text.slice(selectionEnd) };
      words.focus();
      void start();
    },
  };
}
