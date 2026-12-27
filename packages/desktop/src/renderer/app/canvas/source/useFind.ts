import { useCallback, useEffect, useRef, useState } from "react";
import { findIn, fold, step, type Fold, type Hit } from "./find.js";

const MOST = 2000;

export interface Find {
  open: boolean;
  query: string;
  hits: Hit[];
  at: number;
  busy: boolean;
  /** There may be more than what is counted. */
  cut: boolean;
  setOpen: (open: boolean) => void;
  setQuery: (query: string) => void;
  go: (by: 1 | -1) => void;
}

/** The same hit when it still stands, else the next one, else the first. */
const after = (hits: Hit[], was: Hit | null): Hit | null =>
  hits.find((one) => one.page === was?.page && one.start === was.start) ??
  hits.find((one) => !was || one.page > was.page || (one.page === was.page && one.start >= was.start)) ?? hits[0] ?? null;

/**
 * Reads the pages one after the other from the one in sight, so that the first match comes at once.
 * `ordered`: the hits of a page as one reads them.
 * `written`: what the person writes over the pages. When it changes they are counted again, and nothing moves.
 */
export function useFind(count: number, textOf: (page: number) => Promise<string>, ordered: (page: number, hits: Hit[]) => Promise<Hit[]>, written: string, pageNow: () => number, onHit: (hit: Hit) => void): Find {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ hits: Hit[]; busy: boolean }>({ hits: [], busy: false });
  const [current, setCurrent] = useState<Hit | null>(null);
  /** By page. What is written in a form changes the words of its page: they are read again then. */
  const folds = useRef(new Map<number, { from: string; words: Fold }>());
  const tell = useRef(onHit);
  tell.current = onHit;

  useEffect(() => folds.current.clear(), [textOf]);

  const asked = useRef<{ query: string; textOf: unknown; written: string } | null>(null);
  useEffect(() => {
    const was = asked.current;
    const again = open && was?.query === query && was.textOf === textOf && was.written !== written;
    asked.current = open ? { query, textOf, written } : null;
    if (!again) setCurrent(null);
    if (!open || !query.trim()) {
      setResult({ hits: [], busy: false });
      return;
    }
    let gone = false;
    const start = setTimeout(async () => {
      const byPage = new Map<number, Hit[]>();
      const first = Math.max(1, pageNow());
      let chosen = again;
      let total = 0;
      const all = () => [...byPage.keys()].sort((a, b) => a - b).flatMap((page) => byPage.get(page) ?? []);
      const show = (busy: boolean) => setResult({ hits: all(), busy });
      if (!again) setResult({ hits: [], busy: true });
      for (let i = 0; i < count && total < MOST; i += 1) {
        const page = ((first - 1 + i) % count) + 1;
        const from = await textOf(page).catch(() => "");
        if (gone) return;
        const known = folds.current.get(page);
        const words = known?.from === from ? known.words : fold(from);
        folds.current.set(page, { from, words });
        const found = await ordered(page, findIn(page, words, query, MOST - total));
        if (gone) return;
        if (found.length) {
          byPage.set(page, found);
          total += found.length;
          if (!chosen) {
            chosen = true;
            show(true);
            setCurrent(found[0]);
            tell.current(found[0]);
          }
        }
        if (i % 25 === 24 && !again) show(true);
      }
      show(false);
      if (again) setCurrent((before) => after(all(), before));
    }, 160);
    return () => {
      gone = true;
      clearTimeout(start);
    };
  }, [open, query, count, textOf, ordered, written, pageNow]);

  const { hits, busy } = result;
  const at = current ? hits.indexOf(current) : -1;
  const go = useCallback((by: 1 | -1) => {
    const next = hits[step(hits.length, at, by)];
    if (!next) return;
    setCurrent(next);
    tell.current(next);
  }, [hits, at]);

  return { open, query, hits, at, busy, cut: hits.length >= MOST, setOpen, setQuery, go };
}
