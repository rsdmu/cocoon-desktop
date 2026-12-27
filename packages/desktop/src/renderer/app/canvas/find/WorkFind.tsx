import { useEffect, useId, useRef, useState, type RefObject } from "react";
import type { CanvasDoc } from "@cocoon/shared";
import { Button, Field, matchKeys } from "@cocoon/kit";
import { findWords } from "../../../i18n/find.js";
import { useT } from "../../../i18n/index.js";
import { FindBar } from "./FindBar.js";
import { enter } from "./marks.js";
import { useWorkFind } from "./useWorkFind.js";

interface Props {
  doc: CanvasDoc;
  /** Where the editor stands. */
  root: RefObject<HTMLElement | null>;
  readOnly: boolean;
  /** Changes of Cocoon wait: they are decided first. */
  waiting: boolean;
  /** Grows each time the search is asked for: asked again, its words are ready to be written over. */
  asked: number;
  onClose: (entered: boolean) => void;
}

/** Find and replace in a letter, a sheet, slides or an email. */
export function WorkFind({ doc, root, readOnly, waiting, asked, onClose }: Props) {
  const t = useT(findWords);
  const find = useWorkFind(doc, root);
  const [by, setBy] = useState("");
  const bar = useRef<HTMLDivElement>(null);
  const { go, now, hits } = find;

  useEffect(() => bar.current?.querySelector<HTMLInputElement>("input[type=search]")?.select(), [asked]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const way = matchKeys(event, "Mod+G") ? 1 : matchKeys(event, "Mod+Shift+G") ? -1 : 0;
      if (!way) return;
      event.preventDefault();
      go(way);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [go]);

  const close = () => onClose(!readOnly && now !== null && root.current !== null && enter(root.current, now));
  const said = useId();
  const none = hits.length === 0;
  // Said once, over both words. « No match » already stands beside the search.
  const told = none ? "" : waiting ? t("decide") : now?.spot.fixed ? t("calculated") : "";
  const closed = none || waiting;
  return (
    <div ref={bar}>
      <FindBar query={find.query} count={hits.length} at={find.at} busy={find.busy} told={!readOnly && <span id={said}>{told}</span>} onQuery={find.ask} go={go} onClose={close}>
        {!readOnly && (
          <div className="cv-find-line">
            <Field bare label={t("by")} placeholder={t("by")} value={by} onChange={setBy} autoComplete="off" onEnter={() => !closed && !told && find.replace(by)} />
            <Button why={closed || told ? told || t("doneNone") : undefined} aria-describedby={said} onPress={() => find.replace(by)}>{t("one")}</Button>
            <Button why={closed ? told || t("doneNone") : undefined} aria-describedby={said} onPress={() => find.replaceAll(by)}>{t("all")}</Button>
          </div>
        )}
      </FindBar>
    </div>
  );
}
