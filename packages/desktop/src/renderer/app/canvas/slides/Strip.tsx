import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { IconButton, Menu, type MenuItem } from "@cocoon/kit";
import { useT } from "../../../i18n/index.js";
import { slidesWords } from "../../../i18n/slides.js";
import { LAYOUTS, type Layout, type Place } from "./model.js";
import { SlideView } from "./SlideView.js";
import "./Strip.css";

const TAGS = { replace_slide: "tReplace", insert_slide: "tInsert", delete_slide: "tDelete", move_slide: "tMove" } as const;

interface StripProps {
  places: Place[];
  current: string;
  count: number;
  readOnly: boolean;
  onPick: (id: string) => void;
  /** To a place counted from 0, among the slides that are there. */
  onMove: (id: string, to: number) => void;
  onAdd: () => void;
  onCopy: (id: string) => void;
  onDelete: (id: string) => void;
  onLayout: (id: string, layout: Layout) => void;
}

export function Strip({ places, current, count, readOnly, onPick, onMove, onAdd, onCopy, onDelete, onLayout }: StripProps) {
  const t = useT(slidesWords);
  const list = useRef<HTMLOListElement>(null);
  const dragged = useRef<string | null>(null);
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null);

  const itemOf = (id: string) => [...(list.current?.children ?? [])].find((li) => (li as HTMLElement).dataset.slide === id);

  useEffect(() => {
    const at = itemOf(current);
    at?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [current]);

  // At once, so that the next key finds it; and again once it is drawn at its new place.
  const focus = (id: string) => {
    const now = () => itemOf(id)?.querySelector<HTMLElement>(".cv-thumb")?.focus();
    now();
    requestAnimationFrame(now);
  };

  const onKey = (event: KeyboardEvent, place: Place) => {
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
    const at = places.indexOf(place);
    if (event.altKey && step && !readOnly && place.number !== null) {
      event.preventDefault();
      const to = place.number - 1 + step;
      if (to >= 0 && to < count) onMove(place.id, to);
      return focus(place.id);
    }
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if ((event.key === "Delete" || event.key === "Backspace") && !readOnly && place.number !== null) {
      event.preventDefault();
      const next = places[at + 1] ?? places[at - 1];
      onDelete(place.id);
      if (next) focus(next.id);
      return;
    }
    const to = event.key === "Home" ? 0 : event.key === "End" ? places.length - 1 : step ? at + step : -1;
    if (to < 0 || to >= places.length) return;
    event.preventDefault();
    onPick(places[to].id);
    focus(places[to].id);
  };

  const onOver = (event: DragEvent<HTMLLIElement>, place: Place) => {
    if (!dragged.current || place.number === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const box = event.currentTarget.getBoundingClientRect();
    const across = getComputedStyle(list.current!).flexDirection === "row";
    const after = across ? event.clientX > box.left + box.width / 2 : event.clientY > box.top + box.height / 2;
    if (drop?.id !== place.id || drop.after !== after) setDrop({ id: place.id, after });
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    const id = dragged.current;
    const target = places.find((p) => p.id === drop?.id)?.number;
    const from = places.find((p) => p.id === id)?.number;
    if (id && target && from && drop && id !== drop.id) {
      const at = target - 1 + (drop.after ? 1 : 0);
      onMove(id, at > from - 1 ? at - 1 : at);
    }
    dragged.current = null;
    setDrop(null);
  };

  const menuOf = (place: Place): MenuItem[] => {
    const n = place.number!;
    return [
      { id: "copy", label: t("duplicate"), icon: "copy", onPress: () => onCopy(place.id) },
      { id: "earlier", label: t("earlier"), icon: "chevron-up", keys: "Alt+ArrowUp", why: n === 1 ? t("of", { n, all: count }) : undefined, onPress: () => onMove(place.id, n - 2) },
      { id: "later", label: t("later"), icon: "chevron-down", keys: "Alt+ArrowDown", why: n === count ? t("of", { n, all: count }) : undefined, onPress: () => onMove(place.id, n) },
      { id: "l1", kind: "line" },
      { id: "layout", kind: "title", label: t("layout") },
      ...LAYOUTS.map((layout): MenuItem => ({ id: layout, label: t(`layout_${layout}`), checked: place.slide.layout === layout, onPress: () => onLayout(place.id, layout) })),
      { id: "l2", kind: "line" },
      { id: "delete", label: t("delete"), icon: "delete", keys: "Delete", danger: true, onPress: () => onDelete(place.id) },
    ];
  };

  return (
    <nav className="cv-strip" aria-label={t("strip")}>
      <p id="cv-strip-help" className="cv-sr">{readOnly ? "" : t("stripHelp")}</p>
      <ol ref={list} className="cv-strip-list" aria-describedby="cv-strip-help" onDrop={onDrop}>
        {places.map((place) => {
          const title = place.slide.title.trim() || t("untitled");
          const kind = place.proposals[0]?.change.op.op as keyof typeof TAGS | undefined;
          const tag = kind && t(TAGS[kind]);
          const name = place.number === null ? t("newSlide", { title }) : `${t("slideNamed", { n: place.number, title })}${tag ? `. ${t("proposal")}: ${tag}` : ""}`;
          return (
            <li
              key={place.id} data-slide={place.id} data-proposal={kind} className="cv-strip-item"
              data-drop={drop?.id === place.id ? (drop.after ? "after" : "before") : undefined}
              draggable={!readOnly && place.number !== null}
              onDragStart={(e) => { dragged.current = place.id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", title); }}
              onDragOver={(e) => onOver(e, place)}
              onDragEnd={() => { dragged.current = null; setDrop(null); }}
            >
              <button
                type="button" className="cv-thumb" aria-label={name} aria-current={place.id === current || undefined}
                tabIndex={place.id === current ? 0 : -1} onClick={() => onPick(place.id)} onKeyDown={(e) => onKey(e, place)}
              >
                <span className="cv-thumb-page" inert aria-hidden="true"><SlideView slide={place.slide} /></span>
                <span className="cv-thumb-line" aria-hidden="true">
                  <span>{place.number ?? "+"}</span>
                  {tag && <span className="cv-thumb-tag">{tag}</span>}
                </span>
              </button>
              {!readOnly && place.number !== null && (
                <span className="cv-thumb-menu"><Menu
                  label={t("more", { n: place.number })} side="bottom-end" items={menuOf(place)}
                  trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("more", { n: place.number! })} expanded={expanded} onPress={onPress} />}
                /></span>
              )}
            </li>
          );
        })}
      </ol>
      {!readOnly && <IconButton className="cv-strip-add" icon="add" label={t("add")} onPress={onAdd} />}
    </nav>
  );
}
