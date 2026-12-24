import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon.js";
import type { MenuItem, MenuProps } from "./props.js";
import { useAnchor, type AnchorSide } from "./behaviour/anchor.js";
import { showKeys } from "./behaviour/keys.js";
import { useLayer, useLayerHome } from "./behaviour/layer.js";
import { useNarrow } from "./behaviour/media.js";
import { useRoving } from "./behaviour/roving.js";
import "./behaviour/opens.css";
import "./Menu.css";

/** Every side of the anchor, for a trigger that stands in a vertical rail. */
type Props = Omit<MenuProps, "side"> & { side?: AnchorSide };

/** The acts behind one control. The trigger needs no wiring but the props it is given. */
export function Menu({ trigger, items, label, side = "bottom-start", className, style }: Props) {
  const id = useId();
  const home = useLayerHome();
  const [open, setOpen] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!button) return;
    button.setAttribute("aria-haspopup", "menu");
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown" || button.closest('[aria-orientation="vertical"]')) return;
      event.preventDefault();
      setOpen(true);
    };
    button.addEventListener("keydown", onKeydown);
    return () => button.removeEventListener("keydown", onKeydown);
  }, [button]);

  useEffect(() => {
    if (open) button?.setAttribute("aria-controls", id);
    else button?.removeAttribute("aria-controls");
  }, [open, button, id]);

  return (
    <>
      {trigger({ ref: setButton, onPress: () => setOpen((was) => !was), expanded: open })}
      {open && items.length
        ? createPortal(<OpenMenu id={id} items={items} label={label} side={side} button={button} onClose={() => setOpen(false)} className={className} style={style} />, home)
        : null}
    </>
  );
}

interface OpenProps extends Pick<Props, "items" | "label" | "className" | "style"> { id: string; side: AnchorSide; button: HTMLElement | null; onClose: () => void }

function OpenMenu({ id, items, label, side, button, onClose, className, style }: OpenProps) {
  const sheet = useNarrow();
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useAnchor(card, { to: button, side, off: sheet });
  useRoving(list, { items: "[data-row]", axis: "vertical", letters: true });
  useLayer(root, {
    kind: sheet ? "modal" : "float",
    card,
    onLeave: onClose,
    inside: () => [button],
    focus: () => list.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? list.current?.querySelector<HTMLElement>("[data-row]"),
  });
  // One column for the marks when a row has one, so that the words stay on one line.
  const marked = items.some((item) => !("kind" in item) && (item.icon || item.checked !== undefined));
  return (
    <div ref={root} className={`ct-menu${sheet ? " ct-menu-sheet" : ""}`}>
      <div ref={card} className={`ct-menu-card${className ? ` ${className}` : ""}`} style={style}>
        <div ref={list} id={id} role="menu" aria-label={label} className="ct-menu-list">
          {items.map((item) => <Entry key={item.id} item={item} id={`${id}-${item.id}`} marked={marked} onClose={onClose} />)}
        </div>
      </div>
    </div>
  );
}

function Entry({ item, id, marked, onClose }: { item: MenuItem; id: string; marked: boolean; onClose: () => void }) {
  if ("kind" in item) {
    return item.kind === "line"
      ? <div className="ct-menu-line" role="separator" />
      : <p className="ct-menu-title" role="presentation">{item.label}</p>;
  }
  const described = [item.hint && `${id}-hint`, item.why && `${id}-why`].filter(Boolean).join(" ");
  const press = () => {
    if (item.why) return;
    onClose();
    item.onPress();
  };
  return (
    <button
      type="button"
      data-row={item.id}
      className={`ct-menu-row${item.danger ? " ct-menu-danger" : ""}`}
      role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={item.checked}
      aria-disabled={item.why ? true : undefined}
      aria-labelledby={`${id}-label`}
      aria-describedby={described || undefined}
      aria-keyshortcuts={item.keys?.replace("Mod", /Mac|iP/.test(navigator.platform) ? "Meta" : "Control")}
      onClick={press}
      onPointerMove={({ currentTarget, pointerType }) => {
        if (pointerType === "mouse" && document.activeElement !== currentTarget) currentTarget.focus({ preventScroll: true });
      }}
    >
      {marked ? <span className="ct-menu-mark">{item.checked ? <Icon name="check" /> : item.icon ? <Icon name={item.icon} /> : null}</span> : null}
      <span className="ct-menu-words">
        <span id={`${id}-label`}>{item.label}</span>
        {item.hint ? <span className="ct-menu-second" id={`${id}-hint`}>{item.hint}</span> : null}
        {item.why ? <span className="ct-menu-second" id={`${id}-why`}>{item.why}</span> : null}
      </span>
      {item.keys ? <span className="ct-menu-keys" aria-hidden="true">{showKeys(item.keys)}</span> : null}
    </button>
  );
}
