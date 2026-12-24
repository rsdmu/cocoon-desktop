import { useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "./Button.js";
import { IconButton } from "./IconButton.js";
import type { DialogProps } from "./props.js";
import { LayerHome, stopsIn, useLayer } from "./behaviour/layer.js";
import { say } from "./behaviour/say.js";
import "./behaviour/opens.css";
import "./Dialog.css";

/**
 * The one window that stops the work: a question, a form, or something to look at. Every way out
 * (the cross, Escape, a press on the shade) calls `onClose`, once. With `unsaved`, it first asks at
 * its own foot, and what was typed stays in sight.
 */
export function Dialog(props: DialogProps) {
  return props.open ? createPortal(<OpenDialog {...props} />, document.body) : null;
}

function OpenDialog({ onClose, title, size = "m", acts, unsaved, children, "data-testid": testId }: DialogProps) {
  const id = useId();
  const shade = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const before = useRef<HTMLElement | null>(null);
  const [asked, setAsking] = useState(false);
  const asking = asked && Boolean(unsaved);

  const ask = () => {
    before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAsking(true);
  };
  const stay = () => {
    setAsking(false);
    // Once the form is in reach again.
    requestAnimationFrame(() => before.current?.focus({ preventScroll: true }));
  };
  const leave = () => (asking ? stay() : unsaved ? ask() : onClose());

  useLayer(shade, {
    kind: "modal",
    card,
    onLeave: leave,
    focus: () =>
      card.current?.querySelector<HTMLElement>("[data-autofocus]") ??
      (card.current ? stopsIn(card.current).find((control) => !control.closest("header")) : null) ??
      card.current,
  });

  return (
    <div ref={shade} className="ct-dialog" role="dialog" aria-modal="true" aria-labelledby={id} data-testid={testId}>
      <LayerHome value={shade}>
        <div ref={card} className={`ct-dialog-card ct-dialog-${size}`} tabIndex={-1}>
          <header className="ct-dialog-head" inert={asking}>
            <h2 id={id}>{title}</h2>
            <IconButton icon="close" label={say("close")} onPress={leave} />
          </header>
          <div className="ct-dialog-body" inert={asking}>{children}</div>
          {acts ? <footer className="ct-dialog-foot" hidden={asking}>{acts}</footer> : null}
          {asking && unsaved ? (
            <footer className="ct-dialog-foot ct-dialog-ask" role="alertdialog" aria-labelledby={`${id}-ask`}>
              <p id={`${id}-ask`}>{unsaved.question}</p>
              <Button kind="danger" onPress={onClose}>{unsaved.leave}</Button>
              <Button kind="quiet" autoFocus onPress={stay}>{unsaved.stay}</Button>
            </footer>
          ) : null}
        </div>
      </LayerHome>
    </div>
  );
}
