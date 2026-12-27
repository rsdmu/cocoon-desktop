import type { KeyboardEvent, ReactNode } from "react";
import { IconButton, Search } from "@cocoon/kit";
import { useT } from "../../../i18n/index.js";
import { sourceWords } from "../../../i18n/source.js";
import "./find.css";

interface Props {
  query: string;
  count: number;
  at: number;
  /** There may be more than what is counted. */
  more?: boolean;
  busy?: boolean;
  onQuery: (query: string) => void;
  go: (by: 1 | -1) => void;
  onClose: () => void;
  /** Why nothing can be written, over the lines: nothing moves under the hand when it comes. */
  told?: ReactNode;
  /** A second line, in a work one writes. */
  children?: ReactNode;
}

/** The search of a work, on a pane at its foot. */
export function FindBar({ query, count, at, more, busy, onQuery, go, onClose, told, children }: Props) {
  const t = useT(sourceWords);
  const said = !query.trim() ? ""
    : count ? t(more ? "matchMany" : "match", { at: at + 1, count })
    : t(busy ? "finding" : "noMatch");
  const none = count === 0 ? t("noMatch") : undefined;
  const onKeyDown = (event: KeyboardEvent) => {
    // The first Escape empties the field; the kit keeps that one for itself.
    if (event.key === "Escape") onClose();
    else if (event.key === "Enter" && event.shiftKey && event.target instanceof HTMLInputElement) go(-1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div className="cv-src-bar is-find" data-lines={children ? 2 : undefined} role="search" aria-label={t("find")} onKeyDownCapture={(event) => event.shiftKey && event.key === "Enter" && onKeyDown(event)} onKeyDown={onKeyDown}>
      {told && <p className="cv-find-told" role="status">{told}</p>}
      <div className="cv-find-line">
        <Search label={t("find")} value={query} onChange={onQuery} found={said} autoFocus onEnter={() => go(1)} />
        <span className="cv-src-count" aria-hidden="true">{said}</span>
        <IconButton icon="chevron-up" label={t("findBefore")} keys="Shift+Enter" why={none} onPress={() => go(-1)} />
        <IconButton icon="chevron-down" label={t("findAfter")} keys="Enter" why={none} onPress={() => go(1)} />
        <IconButton icon="close" label={t("findClose")} keys="Escape" onPress={onClose} />
      </div>
      {children}
    </div>
  );
}
