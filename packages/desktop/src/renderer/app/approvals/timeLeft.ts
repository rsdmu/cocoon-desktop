import { useEffect, useState } from "react";

/** The time left is said only when it presses. */
export const PRESSING_MS = 120_000;

/** Milliseconds left, renewed each second under two minutes, and not at all before. */
export function useTimeLeft(expiresAt: string, waiting: boolean): number {
  const [now, setNow] = useState(Date.now);
  const left = Date.parse(expiresAt) - now;
  // One that comes long after the page opened is timed from now.
  useEffect(() => setNow(Date.now()), [expiresAt]);
  useEffect(() => {
    if (!waiting || !(left > 0)) return;
    const wait = left > PRESSING_MS ? Math.min(left - PRESSING_MS, 2 ** 31 - 1) : 1000;
    const timer = window.setTimeout(() => setNow(Date.now()), wait);
    return () => window.clearTimeout(timer);
  }, [left, waiting]);
  return left;
}
