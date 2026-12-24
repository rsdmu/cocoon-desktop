import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { sourceWords } from "../../../i18n/source.js";
import { useT } from "../../../i18n/index.js";
import { IconButton, Menu, Search, type MenuItem } from "@cocoon/kit";
import type { Find } from "./useFind.js";

export type Mode = "page" | "text";

export interface SourceBarProps {
  /** Where a movement wakes the pane. */
  root: RefObject<HTMLElement | null>;
  image: boolean;
  mode: Mode;
  onMode: (mode: Mode) => void;
  /** The file itself cannot be shown: only its text is left. */
  textOnly: boolean;
  page: number;
  count: number;
  onPage: (page: number) => void;
  fitted: boolean;
  onFit: () => void;
  onTurn: () => void;
  find: Find;
}

/** Moving, scrolling or a key wakes the pane; it leaves the pages alone a moment later. */
const REST = 1800;

function useAwake(root: RefObject<HTMLElement | null>): boolean {
  const [awake, setAwake] = useState(true);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let timer = 0;
    const wake = () => {
      setAwake(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAwake(false), REST);
    };
    wake();
    const signs = ["pointermove", "pointerdown", "scroll", "keydown"] as const;
    for (const sign of signs) el.addEventListener(sign, wake, { capture: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const sign of signs) el.removeEventListener(sign, wake, { capture: true });
    };
  }, [root]);
  return awake;
}

/** The one pane of the viewer: where one is, the search, and in « More » the other ways to look. */
export function SourceBar(props: SourceBarProps) {
  const t = useT(sourceWords);
  const { find, image, mode, textOnly, count } = props;
  const awake = useAwake(props.root);
  const opener = useRef<HTMLButtonElement>(null);
  const was = useRef(find.open);
  useEffect(() => {
    if (was.current && !find.open) opener.current?.focus();
    was.current = find.open;
  }, [find.open]);

  if (find.open) return <FindBar find={find} />;
  const text = mode === "text";
  const ways: MenuItem[] = [
    ...(text ? [] : [{ id: "fit", label: t("fit"), checked: props.fitted, onPress: props.onFit }]),
    ...(image && !text ? [{ id: "turn", label: t("turn"), onPress: props.onTurn }] : []),
    ...(textOnly ? [] : [{ id: "text", label: t("textOnly"), checked: text, onPress: () => props.onMode(text ? "page" : "text") }]),
  ];
  return (
    <div className="cv-src-bar" data-awake={awake || undefined} role="group" aria-label={t("tools")}>
      {count > 1 && <PageField page={props.page} count={count} onPage={props.onPage} />}
      <IconButton ref={opener} icon="search" label={t("find")} keys="Mod+F" onPress={() => find.setOpen(true)} />
      {ways.length > 0 && (
        <Menu
          label={t("more")} side="top-end" items={ways}
          trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("more")} expanded={expanded} onPress={onPress} />}
        />
      )}
    </div>
  );
}

function PageField({ page, count, onPage }: { page: number; count: number; onPage: (page: number) => void }) {
  const t = useT(sourceWords);
  const [typed, setTyped] = useState<string | null>(null);
  const go = () => {
    const asked = Number.parseInt(typed ?? "", 10);
    setTyped(null);
    if (Number.isFinite(asked)) onPage(Math.min(count, Math.max(1, asked)));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Enter") go();
    else if (event.key === "Escape") setTyped(null);
    else if (by) onPage(Math.min(count, Math.max(1, page + by)));
    else return;
    event.preventDefault();
  };
  return (
    <label className="cv-src-number">
      <input
        aria-label={`${t("pageNumber")}, ${t("of", { count })}`}
        inputMode="numeric"
        autoComplete="off"
        style={{ width: `calc(${String(count).length}ch + var(--ct-space-4))` }}
        value={typed ?? String(page)}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setTyped(event.target.value.replace(/\D/g, "").slice(0, 5))}
        onKeyDown={onKeyDown}
        onBlur={() => typed !== null && go()}
      />
      <span aria-hidden="true">{t("of", { count })}</span>
    </label>
  );
}

function FindBar({ find }: { find: Find }) {
  const t = useT(sourceWords);
  const { hits, at, busy, query } = find;
  const said = !query.trim() ? ""
    : hits.length ? t(busy || find.cut ? "matchMany" : "match", { at: at + 1, count: hits.length })
    : t(busy ? "finding" : "noMatch");
  const none = hits.length === 0 ? t("noMatch") : undefined;
  const onKeyDown = (event: KeyboardEvent) => {
    // The first Escape empties the field; the kit keeps that one for itself.
    if (event.key === "Escape") find.setOpen(false);
    else if (event.key === "Enter" && event.shiftKey && event.target instanceof HTMLInputElement) find.go(-1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div className="cv-src-bar is-find" role="search" aria-label={t("find")} onKeyDownCapture={(event) => event.shiftKey && event.key === "Enter" && onKeyDown(event)} onKeyDown={onKeyDown}>
      <Search label={t("find")} value={query} onChange={find.setQuery} found={said} autoFocus onEnter={() => find.go(1)} />
      <span className="cv-src-count" aria-hidden="true">{said}</span>
      <IconButton icon="chevron-up" label={t("findBefore")} keys="Shift+Enter" why={none} onPress={() => find.go(-1)} />
      <IconButton icon="chevron-down" label={t("findAfter")} keys="Enter" why={none} onPress={() => find.go(1)} />
      <IconButton icon="close" label={t("findClose")} keys="Escape" onPress={() => find.setOpen(false)} />
    </div>
  );
}
