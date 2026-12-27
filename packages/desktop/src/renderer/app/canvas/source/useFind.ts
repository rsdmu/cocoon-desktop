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

/** Reads the pages one after the other from the one in sight, so that the first match comes at once. */
export function useFind(count: number, textOf: (page: number) => Promise<string>, pageNow: () => number, onHit: (hit: Hit) => void): Find {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ hits: Hit[]; busy: boolean }>({ hits: [], busy: false });
  const [current, setCurrent] = useState<Hit | null>(null);
  /** By page. What is written in a form changes the words of its page: they are read again then. */
  const folds = useRef(new Map<number, { from: string; words: Fold }>());
  const tell = useRef(onHit);
  tell.current = onHit;

  useEffect(() => folds.current.clear(), [textOf]);

  useEffect(() => {
    setCurrent(null);
    if (!open || !query.trim()) {
      setResult({ hits: [], busy: false });
      return;
    }
    let gone = false;
    const start = setTimeout(async () => {
      const byPage = new Map<number, Hit[]>();
      const first = Math.max(1, pageNow());
      let chosen = false;
      let total = 0;
      const show = (busy: boolean) => setResult({ hits: [...byPage.keys()].sort((a, b) => a - b).flatMap((page) => byPage.get(page) ?? []), busy });
      setResult({ hits: [], busy: true });
      for (let i = 0; i < count && total < MOST; i += 1) {
        const page = ((first - 1 + i) % count) + 1;
        const from = await textOf(page).catch(() => "");
        if (gone) return;
        const known = folds.current.get(page);
        const words = known?.from === from ? known.words : fold(from);
        folds.current.set(page, { from, words });
        const found = findIn(page, words, query, MOST - total);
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
        if (i % 25 === 24) show(true);
      }
      show(false);
    }, 160);
    return () => {
      gone = true;
      clearTimeout(start);
    };
  }, [open, query, count, textOf, pageNow]);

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
