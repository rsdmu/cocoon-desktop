import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { DEFAULT_SETTINGS } from "@cocoon/shared";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";

const MOST = 0.6;
const LEAST_PX = 320;
const LEAST_SHARE = 0.25;
const STEP = 0.02;

/** The least share of this window: 320 px, and never under what the settings can keep. */
const leastOf = (windowWidth: number) => Math.min(MOST, Math.max(LEAST_SHARE, LEAST_PX / windowWidth));

export const within = (share: number, windowWidth: number) =>
  Math.min(MOST, Math.max(leastOf(windowWidth), share));

interface HandleProps {
  side: "left" | "right";
  share: number;
  /** While it moves. */
  onMove: (share: number) => void;
  /** Where it was let go: this one is kept. */
  onKeep: (share: number) => void;
}

/** Between the work and the conversation: dragged with a hand, a slider for the keyboard. */
export function Handle({ side, share, onMove, onKeep }: HandleProps) {
  const t = useT(shellWords);
  const from = useRef<{ x: number; share: number; now: number } | null>(null);
  const shown = within(share, window.innerWidth);

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    from.current = { x: event.clientX, share: shown, now: shown };
  };
  const move = (event: PointerEvent) => {
    const start = from.current;
    if (!start) return;
    const travel = (event.clientX - start.x) / window.innerWidth;
    start.now = within(start.share + (side === "right" ? -travel : travel), window.innerWidth);
    onMove(start.now);
  };
  const up = () => {
    const start = from.current;
    from.current = null;
    if (start && start.now !== start.share) onKeep(start.now);
  };
  const key = (event: KeyboardEvent) => {
    const wider = side === "right" ? "ArrowLeft" : "ArrowRight";
    const thinner = side === "right" ? "ArrowRight" : "ArrowLeft";
    const next =
      event.key === wider ? shown + STEP
      : event.key === thinner ? shown - STEP
      : event.key === "Home" ? 0
      : event.key === "End" ? MOST
      : null;
    if (next === null) return;
    event.preventDefault();
    onKeep(within(next, window.innerWidth));
  };

  const percent = Math.round(shown * 100);
  return (
    <div
      className="sh-handle"
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={t("resize")}
      aria-valuemin={Math.round(leastOf(window.innerWidth) * 100)}
      aria-valuemax={MOST * 100}
      aria-valuenow={percent}
      aria-valuetext={t("resizeValue", { n: percent })}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => onKeep(within(DEFAULT_SETTINGS.chatWidth, window.innerWidth))}
      onKeyDown={key}
    />
  );
}
