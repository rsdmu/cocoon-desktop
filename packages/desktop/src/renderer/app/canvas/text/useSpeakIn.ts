import { useEffect, useRef, useState, type RefObject } from "react";
import { newId, runsText, type Bilingual } from "@cocoon/shared";
import { isComposing, toast } from "@cocoon/kit";
import { useStore } from "../../../client/store.js";
import { useSay, useT } from "../../../i18n/index.js";
import { voiceWords } from "../../../i18n/voice.js";
import { useLive } from "../../voice/recorder.js";
import { useDictation } from "../../voice/useDictation.js";
import type { EditorCore } from "./core.js";
import { caret, indexOf, insertText, isText, lengthOf, ordered, type Pos } from "./model.js";

const wordsOf = (core: EditorCore, blockId: string): string => {
  const block = core.blocks[indexOf(core.blocks, blockId)];
  return isText(block) ? runsText(block.runs) : "";
};

/** One speaks in a document: the words come at the caret, over what is selected, and « Undo » takes them back in one step. */
export function useSpeakIn(core: EditorCore, pane: RefObject<HTMLElement | null>) {
  const t = useT(voiceWords);
  const say = useSay();
  const status = useStore((s) => s.app?.voice?.state);
  const recording = useLive() !== null;
  const [wanted, setWanted] = useState(false);
  const [told, setTold] = useState("");
  /** What was written until now, and where it begins. */
  const spot = useRef<{ at: Pos; said: string } | null>(null);

  const settle = () => {
    core.flush();
    core.spoken = null;
  };
  const trouble = (why: Bilingual) => void toast({ text: say(why), tone: "warning" });

  const { state, level, start, stop, giveUp } = useDictation({
    onWords: (text) => {
      const words = text.replace(/\s+/g, " ").trim();
      if (!words || !core.sel) return;
      let over = core.sel;
      if (spot.current) {
        const { at, said } = spot.current;
        // Something else may have been written in the line meanwhile: its place is found again, or it is left as it is.
        const line = wordsOf(core, at.blockId);
        const offset = line.startsWith(said, at.offset) ? at.offset : line.indexOf(said);
        if (offset < 0) return giveUp();
        over = { anchor: { ...at, offset }, focus: { ...at, offset: offset + said.length } };
      }
      const ends = ordered(core.blocks, over);
      if (!ends) return giveUp();
      const before = wordsOf(core, ends.from.blockId).slice(0, ends.from.offset);
      const after = wordsOf(core, ends.to.blockId).slice(ends.to.offset);
      const said = `${before && !/\s$/.test(before) ? " " : ""}${words}${/^[\p{L}\p{N}]/u.test(after) ? " " : ""}`;
      const edit = insertText(core.blocks, over, said);
      // One may be writing elsewhere by now: the caret is not taken from there.
      core.commit(edit, { quiet: !core.focused() });
      const end = edit.sel?.focus;
      if (end) spot.current = { at: { ...end, offset: end.offset - said.length }, said };
    },
    onTrouble: trouble,
    onEnd: (whole) => {
      settle();
      setTold("");
      if (!whole) return;
      if (spot.current) setTold(t("inPlace"));
      else trouble({ en: voiceWords.en.nothing, fr: voiceWords.fr.nothing });
    },
  });
  const live = state !== "off";

  useEffect(() => {
    if (state === "on") setTold(t("listening"));
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  // The text belongs to the voice meanwhile. Escape or Enter ends it; Escape again gives the text back at once.
  useEffect(() => {
    if (!live) return;
    const off = new AbortController();
    const inside = (event: Event, where: HTMLElement | null) => event.target instanceof Node && Boolean(where?.contains(event.target));
    const mine = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    for (const name of ["beforeinput", "paste", "cut", "drop"] as const) {
      window.addEventListener(name, (event) => { if (inside(event, core.root)) mine(event); }, { capture: true, signal: off.signal });
    }
    window.addEventListener("keydown", (event) => {
      const written = inside(event, core.root);
      if (isComposing(event) || !(written || (event.key === "Escape" && inside(event, pane.current)))) return;
      if (event.key === "Escape") (state === "on" ? stop : giveUp)();
      else if (event.key === "Enter") stop();
      // « Save » and « Tab » do what they always do; the rest would change the words.
      else if (event.key === "Tab" || ((event.metaKey || event.ctrlKey) && !/^[zyxvbiu]$/i.test(event.key))) return;
      mine(event);
    }, { capture: true, signal: off.signal });
    return () => off.abort();
  }, [core, pane, live, state, stop, giveUp]);
  // Another document is opened: what was said stays in this one.
  useEffect(() => () => settle(), [core]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (status !== "ready" || !wanted) return;
    setWanted(false);
    toast({ text: t("ready") });
  }, [status, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    has: status !== undefined && !recording,
    state, level, stop, told,
    setup: wanted && status !== "ready",
    closeSetup: () => setWanted(false),
    start: () => {
      if (status !== "ready") return setWanted(true);
      const last = core.blocks[core.blocks.length - 1];
      if (!core.sel) core.commit({ blocks: core.blocks, sel: caret(last.id, isText(last) ? lengthOf(last) : 0) });
      else core.restoreSel();
      core.flush();
      core.spoken = newId("v");
      spot.current = null;
      void start();
    },
  };
}
