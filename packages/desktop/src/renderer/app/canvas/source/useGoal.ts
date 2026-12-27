import { useCallback, useEffect, useRef, useState } from "react";
import type { CanvasDoc } from "@cocoon/shared";
import { sourceWords } from "../../../i18n/source.js";
import { useT } from "../../../i18n/index.js";
import { hear } from "../../areas.js";
import { findExcerpt, pageOf, type Hit } from "./find.js";

export interface Goal { page: number; hit: Hit | null }

const nameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

/**
 * « Show me where it says so »: goes to the page and finds the words quoted. Asked while the file
 * still opens, it waits for it.
 */
export function useGoal(
  doc: CanvasDoc, count: number, textOf: (page: number) => Promise<string>,
  quoted: (page: number, excerpt: string) => Hit | null, goTo: (page: number) => void,
) {
  const t = useT(sourceWords);
  const [asked, setAsked] = useState<{ page: number | null; excerpt: string; at: number } | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [told, setTold] = useState("");
  const { id, sourcePath, title } = doc;
  const now = useRef({ textOf, quoted, goTo, t });
  now.current = { textOf, quoted, goTo, t };

  useEffect(() => {
    const reveal = hear("reveal", ({ docId, page, excerpt }) => {
      if (docId !== id || (page === undefined && !excerpt)) return;
      setAsked((old) => {
        // One press can come twice: as a source, with its words, then as a place, without them.
        const same = old && !excerpt && old.excerpt && (old.page ?? page) === page && Date.now() - old.at < 1500;
        return same ? old : { page: page ?? null, excerpt: excerpt ?? "", at: Date.now() };
      });
    });
    const citation = hear("citation", ({ citation: source }) => {
      const mine = sourcePath ? source.sourcePath === sourcePath || nameOf(source.sourcePath) === nameOf(sourcePath) : source.fileName === title;
      if (mine) setAsked({ page: pageOf(source.location), excerpt: source.excerpt, at: Date.now() });
    });
    return () => {
      reveal();
      citation();
    };
  }, [id, sourcePath, title]);

  useEffect(() => {
    if (!asked || count === 0) return;
    let gone = false;
    void (async () => {
      const { page, excerpt } = asked;
      const pages = page === null ? Array.from({ length: count }, (_, i) => i + 1) : [Math.min(count, Math.max(1, page))];
      let hit: Hit | null = null;
      for (const one of excerpt.trim() ? pages : []) {
        hit = findExcerpt(one, await now.current.textOf(one).catch(() => ""), excerpt) ?? now.current.quoted(one, excerpt);
        if (gone) return;
        if (hit) break;
      }
      const at = hit?.page ?? pages[0];
      now.current.goTo(at);
      setGoal({ page: at, hit });
      setTold(now.current.t(hit ? "toldWords" : "toldPage", { page: at }));
    })();
    return () => { gone = true; };
  }, [asked, count]);

  const forget = useCallback(() => {
    setAsked(null);
    setGoal(null);
    setTold("");
  }, []);

  return { goal, told, forget };
}
