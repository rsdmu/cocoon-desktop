/** Long enough to find it with the eye. */
export const FOUND_MS = 3000;

/** Goes to one line of the thread and marks it. What is given back takes the mark away. */
export function showFound(found: HTMLElement): () => void {
  const show = () => found.scrollIntoView({ block: "center" });
  show();
  // What was far is laid out only now: its place is right on the next frame.
  const frame = requestAnimationFrame(show);
  found.tabIndex = -1;
  found.focus({ preventScroll: true });
  found.dataset.sought = "";
  return () => {
    cancelAnimationFrame(frame);
    delete found.dataset.sought;
  };
}
