import { useEffect, useRef, useState, type RefObject } from "react";
import { setSelection } from "../../../client/store.js";
import { sourceWords } from "../../../i18n/source.js";
import { useT } from "../../../i18n/index.js";
import { Button } from "@cocoon/kit";
import { tell } from "../../areas.js";

const MOST = 8000;

/**
 * What is selected here is what the next message is about. The selection of the page is lost when
 * the composer takes the focus, so it is only forgotten when one presses elsewhere in the source.
 */
export function AskHere({ docId, root }: { docId: string; root: RefObject<HTMLElement | null> }) {
  const t = useT(sourceWords);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLDivElement>(null);
  const held = useRef(false);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let pressed = false;

    const read = () => {
      const now = document.getSelection();
      const range = now && now.rangeCount > 0 ? now.getRangeAt(0) : null;
      const inside = Boolean(range && el.contains(range.commonAncestorContainer));
      const text = inside ? (now?.toString() ?? "").replace(/[ \t]+/g, " ").trim().slice(0, MOST) : "";
      if (!text || !range) {
        setAt(null);
        if (inside && held.current) {
          held.current = false;
          setSelection(null);
        }
        return;
      }
      held.current = true;
      setSelection({ docId, text });
      if (pressed) return;
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 1);
      const last = rects[rects.length - 1] ?? range.getBoundingClientRect();
      const frame = el.getBoundingClientRect();
      setAt({
        left: Math.min(frame.width - 120, Math.max(120, last.right - frame.left)),
        top: Math.min(frame.height - 64, Math.max(64, last.bottom - frame.top + 8)),
      });
    };

    const onDown = (event: PointerEvent) => {
      if (button.current?.contains(event.target as Node)) return;
      pressed = true;
      setAt(null);
    };
    const onUp = () => {
      if (!pressed) return;
      pressed = false;
      setTimeout(read);
    };
    const onScroll = () => setAt(null);
    document.addEventListener("selectionchange", read);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("scroll", onScroll, true);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      document.removeEventListener("selectionchange", read);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      if (held.current) setSelection(null);
      held.current = false;
    };
  }, [docId, root]);

  if (!at) return null;
  return (
    // The press must not take the selection away before it is read.
    <div ref={button} className="cv-src-ask" style={at} onPointerDown={(event) => event.preventDefault()} onMouseDown={(event) => event.preventDefault()}>
      <Button
        kind="plain"
        icon="chat"
        onPress={() => {
          setAt(null);
          tell("side", "chat");
          tell("compose", { text: "", focus: true });
        }}
      >
        {t("ask")}
      </Button>
    </div>
  );
}
