import { useRef } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./IconButton.js";
import type { PopoverProps } from "./props.js";
import { useAnchor } from "./behaviour/anchor.js";
import { LayerHome, stopsIn, useLayer, useLayerHome } from "./behaviour/layer.js";
import { useNarrow } from "./behaviour/media.js";
import { say } from "./behaviour/say.js";
import "./behaviour/opens.css";
import "./Popover.css";

/**
 * Something small beside what opened it: a note, a few fields. On a phone it is a sheet at the
 * foot, with its name and a cross; a `passive` one stays under its field, which keeps the focus.
 * A press on the anchor does not close it: the control that opened it does that itself.
 */
export function Popover(props: PopoverProps) {
  const home = useLayerHome();
  return props.open ? createPortal(<OpenPopover {...props} />, home) : null;
}

function OpenPopover({ onClose, anchor, label, side = "bottom-start", children, passive = false, className, style }: PopoverProps) {
  const narrow = useNarrow();
  const sheet = narrow && !passive;
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useAnchor(card, { to: anchor, side, off: sheet });
  useLayer(root, {
    kind: sheet ? "modal" : "float",
    card,
    onLeave: onClose,
    inside: () => [anchor instanceof Element ? anchor : null],
    focus: passive
      ? false
      : () =>
          card.current?.querySelector<HTMLElement>("[data-autofocus]") ??
          (card.current ? stopsIn(card.current).find((control) => !control.closest("header")) : null) ??
          root.current,
  });
  return (
    <div
      ref={root}
      className={`ct-popover${sheet ? " ct-popover-sheet" : ""}`}
      role={passive ? undefined : "dialog"}
      aria-label={passive ? undefined : label}
      aria-modal={sheet || undefined}
    >
      <LayerHome value={root}>
        <div ref={card} className="ct-popover-card">
          {sheet ? (
            <header className="ct-popover-head">
              <span aria-hidden="true">{label}</span>
              <IconButton icon="close" label={say("close")} onPress={onClose} />
            </header>
          ) : null}
          <div className={`ct-popover-body${className ? ` ${className}` : ""}`} style={style}>{children}</div>
        </div>
      </LayerHome>
    </div>
  );
}
