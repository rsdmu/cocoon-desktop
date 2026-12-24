import { useId, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./IconButton.js";
import type { PanelProps } from "./props.js";
import { Segment } from "./Segment.js";
import { LayerHome, stopsIn, useLayer } from "./behaviour/layer.js";
import { useRoomRight } from "./behaviour/room.js";
import { say } from "./behaviour/say.js";
import "./behaviour/opens.css";
import "./Panel.css";

/**
 * The one panel: at the right, one width, one head, one movement; on a phone, a sheet from the
 * foot. `docked` stands beside the work, which stays in reach; `over` holds the page behind it.
 * While a docked one is open, `--ct-room-right` on the page says how much room it takes:
 * `padding-right: var(--ct-room-right, 0px)`. Move it with `--panel-top` and `--panel-bottom`.
 */
export function Panel(props: PanelProps) {
  if (!props.open) return null;
  return props.mode === "over" ? createPortal(<OverPanel {...props} />, document.body) : <DockedPanel {...props} />;
}

function OverPanel(props: PanelProps) {
  const id = useId();
  const shade = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useLayer(shade, { kind: "modal", card, onLeave: props.onClose, focus: () => firstIn(card.current) });
  return (
    <div ref={shade} className="ct-panel-over" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
      <LayerHome value={shade}><Card {...props} id={id} card={card} /></LayerHome>
    </div>
  );
}

function DockedPanel(props: PanelProps) {
  const id = useId();
  const card = useRef<HTMLElement>(null);
  useRoomRight(card);
  useLayer(card, {
    kind: "docked",
    onLeave: props.onClose,
    // A key that opened it takes the person in; a mouse, or a press on the work, keeps its place.
    focus: () => card.current?.querySelector<HTMLElement>("[data-autofocus]") ?? (byKeyboard() ? firstIn(card.current) : false),
  });
  return <Card {...props} id={id} card={card} docked />;
}

const byKeyboard = (): boolean => Boolean(document.activeElement?.matches("a:focus-visible, button:focus-visible"));

const firstIn = (card: HTMLElement | null): HTMLElement | null =>
  card && (card.querySelector<HTMLElement>("[data-autofocus]") ?? stopsIn(card).find((control) => !control.closest("header")) ?? card);

interface CardProps extends PanelProps { id: string; card: RefObject<HTMLElement | null>; docked?: boolean }

function Card({ id, card, docked, onClose, title, of, count, tabs, tab, onTab, onBack, foot, children, className, style }: CardProps) {
  const tabbed = Boolean(tabs?.length);
  const words: ReactNode = (
    <h2 id={`${id}-title`} className={tabbed ? "ct-panel-unseen" : undefined}>
      {title}
      {of ? <span className="ct-panel-of"> · {of}</span> : null}
      {count === undefined ? null : <span className="ct-panel-count"> {count}</span>}
    </h2>
  );
  const names = ["ct-panel", tabbed && "ct-panel-tall", className].filter(Boolean).join(" ");
  const chosen = tab ?? tabs?.[0]?.id ?? "";
  return (
    <section
      ref={card}
      className={names}
      style={style}
      tabIndex={-1}
      role={docked ? "complementary" : "presentation"}
      aria-labelledby={docked ? `${id}-title` : undefined}
      data-panel={docked ? "docked" : "over"}
    >
      <header className={`ct-panel-head${onBack || tabbed ? " ct-panel-head-close" : ""}`}>
        {onBack ? <IconButton icon="back" label={say("back")} onPress={onBack} /> : null}
        {words}
        {tabs && tabbed ? <Segment as="tabs" idBase={id} label={title} items={tabs} value={chosen} onChange={(next) => onTab?.(next)} /> : null}
        <span className="ct-panel-acts"><IconButton icon="close" label={say("close")} onPress={onClose} /></span>
      </header>
      <div
        className="ct-panel-body"
        {...(tabbed ? { role: "tabpanel", id: `${id}-panel-${chosen}`, "aria-labelledby": `${id}-tab-${chosen}` } : {})}
      >
        {children}
      </div>
      {foot ? <footer className="ct-panel-foot">{foot}</footer> : null}
    </section>
  );
}
