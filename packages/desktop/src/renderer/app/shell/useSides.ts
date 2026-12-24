import { useCallback, useEffect, useRef, useState } from "react";
import { hear } from "../areas.js";
import type { Side } from "./changed.js";
import { answerCommands } from "./commands.js";

const FIELD = "textarea, [contenteditable='true'], input:not([type='hidden']):not([type='file'])";
const WORK = "[data-canvas-focus], [contenteditable='true'], [role='grid']";

/** On the next frame: what was hidden can take the focus only once it is shown. */
function focusIn(place: HTMLElement | null, wanted: string): void {
  requestAnimationFrame(() => {
    if (!place || place.contains(document.activeElement)) return;
    (place.querySelector<HTMLElement>(wanted) ?? place).focus({ preventScroll: true });
  });
}

/**
 * Which side is shown and where the focus goes. In a wide window the conversation is `open` or put
 * away; in a narrow one `side` is the one that is seen.
 */
export function useSides(hasWork: boolean, narrow: boolean) {
  const [open, setOpen] = useState(true);
  const [side, setSide] = useState<Side>("chat");
  const chat = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  /** `focus`: asked by hand. What comes by itself never takes the focus. */
  const showChat = useCallback((focus: boolean) => {
    setOpen(true);
    setSide("chat");
    if (focus) focusIn(chat.current, FIELD);
  }, []);
  const showCanvas = useCallback((focus: boolean) => {
    setSide("canvas");
    if (focus) focusIn(canvas.current, WORK);
  }, []);
  const hideChat = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => opener.current?.focus());
  }, []);

  useEffect(() => hear("side", (next) => (next === "chat" ? showChat(false) : showCanvas(false))), [showChat, showCanvas]);
  useEffect(() => hear("compose", () => showChat(false)), [showChat]);
  useEffect(
    () =>
      answerCommands((command) => {
        if (command === "focusCanvas" && hasWork) {
          showCanvas(true);
          return true;
        }
        if (command !== "focusChat") return false;
        // Pressed from inside it, the same keys put it away.
        const inside = hasWork && (chat.current?.contains(document.activeElement) ?? false);
        if (!inside) showChat(true);
        else if (narrow) showCanvas(true);
        else hideChat();
        return true;
      }),
    [hasWork, narrow, showChat, showCanvas, hideChat],
  );

  return { open, side, chat, canvas, opener, showChat, showCanvas };
}
