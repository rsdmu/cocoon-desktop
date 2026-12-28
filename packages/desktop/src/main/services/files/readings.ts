import type { Read } from "./readers.js";

const MOST = 8;
const MINUTES = 10;

/**
 * The last files read for a question, in memory alone and for some minutes: the question that follows
 * does not read them again. A long scan takes minutes.
 */
export function createReadings(): (key: string, read: () => Promise<Read>) => Promise<Read> {
  const kept = new Map<string, Promise<Read>>();
  let timer: NodeJS.Timeout | undefined;
  return (key, read) => {
    const reading = kept.get(key) ?? read();
    // The last one asked for is the last to leave.
    kept.delete(key);
    kept.set(key, reading);
    if (kept.size > MOST) kept.delete(kept.keys().next().value!);
    reading.catch(() => kept.get(key) === reading && kept.delete(key));
    clearTimeout(timer);
    timer = setTimeout(() => kept.clear(), MINUTES * 60_000);
    timer.unref();
    return reading;
  };
}
