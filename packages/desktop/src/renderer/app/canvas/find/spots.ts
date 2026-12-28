import { cellText, parseInput, runsText, toA1, type Block, type Cell, type DocContent, type DocOp, type LocaleCode, type Slide } from "@cocoon/shared";
import { setCells, typed } from "../sheet/edits.js";
import { drawn } from "../slides/model.js";
import { findIn, fold, type Fold } from "../source/find.js";
import { insertText, isText } from "../text/model.js";
import { cellAt, setCell, widthOf } from "../text/table.js";

/** Words of a work that stand in one place: a paragraph, a cell, a line of a slide. */
export interface Spot {
  key: string;
  text: string;
  /** Where an editor is asked to go. */
  place: { blockId?: string; cell?: string; slideId?: string; range?: { sheetId: string; a1: string } };
  /** Calculated, or shown rounded: its words are found and never written over. */
  fixed?: boolean;
}

export interface Hit { spot: Spot; start: number; end: number }

/** Words put in the place of others, in one spot. */
interface Put { start: number; end: number; text: string }
type Puts = Map<string, Put[]>;

const written = (text: string, puts: readonly Put[] = []): string =>
  [...puts].reverse().reduce((now, put) => now.slice(0, put.start) + put.text + now.slice(put.end), text);

/* ───────── What is searched, in the order one reads ───────── */

const rowsOf = (count: number): number[] => Array.from({ length: count + 1 }, (_, i) => i - 1);

function inBlock(block: Block): Spot[] {
  const at = { blockId: block.id };
  if (isText(block)) return [{ key: block.id, text: runsText(block.runs), place: at }];
  if (block.type === "image") return block.caption ? [{ key: `${block.id}/caption`, text: block.caption, place: at }] : [];
  const cols = widthOf(block);
  return rowsOf(block.rows.length).flatMap((row) =>
    Array.from({ length: cols }, (_, col) => ({ key: `${block.id}/${row}:${col}`, text: cellAt(block, row, col), place: { ...at, cell: `${row}:${col}` } })));
}

/** Rewrites every line of a slide that is seen. It names each one, so it also lists them. */
function eachLine(slide: Slide, say: (part: string, text: string) => string): Slide {
  const next: Slide = { ...slide, title: say("title", slide.title), bullets: slide.bullets.map((text, i) => say(`left-${i}`, text)) };
  const { table, chart } = drawn(slide);
  if (slide.bulletsRight && slide.layout !== "title" && slide.layout !== "content") next.bulletsRight = slide.bulletsRight.map((text, i) => say(`right-${i}`, text));
  if (table) {
    next.table = {
      headers: table.headers.map((text, col) => say(`cell--1-${col}`, text)),
      rows: table.rows.map((line, row) => line.map((text, col) => say(`cell-${row}-${col}`, text))),
    };
  }
  if (chart) {
    next.chart = {
      ...chart,
      labels: chart.labels.map((text, i) => say(`label-${i}`, text)),
      series: chart.series.map((one, i) => ({ ...one, name: say(`series-${i}`, one.name) })),
    };
  }
  next.notes = say("notes", slide.notes);
  return next;
}

function inSlide(slide: Slide): Spot[] {
  const spots: Spot[] = [];
  eachLine(slide, (part, text) => {
    spots.push({ key: `${slide.id}/${part}`, text, place: { slideId: slide.id } });
    return text;
  });
  return spots;
}

/** What is shown says all there is: read again, it gives the same value. */
const isWhole = (cell: Cell, shown: string, locale: LocaleCode): boolean =>
  !cell.formula && !cell.error && ((typeof cell.value === "string" && cell.format !== "date") || parseInput(shown, locale).value === cell.value);

/** What each cell shows. A cell that is written is another one, so what is held here is never old. */
const shownIn = { en: new WeakMap<Cell, { text: string; fixed: boolean }>(), fr: new WeakMap<Cell, { text: string; fixed: boolean }>() };
function shownOf(cell: Cell, locale: LocaleCode): { text: string; fixed: boolean } {
  let shown = shownIn[locale].get(cell);
  if (!shown) {
    const text = cellText(cell, locale);
    shownIn[locale].set(cell, (shown = { text, fixed: !isWhole(cell, text, locale) }));
  }
  return shown;
}

export function spotsOf(content: DocContent, locale: LocaleCode): Spot[] {
  switch (content.kind) {
    case "text": return content.blocks.flatMap(inBlock);
    case "email": return [{ key: "subject", text: content.email.subject, place: {} }, ...content.email.blocks.flatMap(inBlock)];
    case "slides": return content.slides.flatMap(inSlide);
    case "sheet":
      return content.sheets.flatMap((sheet) => [...sheet.rows.flatMap((line, row) => line.flatMap((cell, col) => {
        // A line read from a file can have holes.
        if (!cell) return [];
        const { text, fixed } = shownOf(cell, locale);
        if (!text) return [];
        const a1 = toA1(row, col);
        return [{ key: `${sheet.id}/${a1}`, text, place: { range: { sheetId: sheet.id, a1 } }, fixed }];
      })), ...sheet.charts.map(({ id, title, labelsRange }) => ({ key: `${sheet.id}/${id}`, text: title, place: { range: { sheetId: sheet.id, a1: labelsRange.split(":")[0] } } }))]);
    case "source": return [];
  }
}

/* ───────── The search ───────── */

const QUOTES = /[’‘]/g;
const plain = (text: string): string => text.normalize("NFC").replace(QUOTES, "'").replace(/\s+/g, " ").toLowerCase();

/**
 * Accents and capitals do not count, so « ecole » finds « école ». But when the words stand there
 * exactly as they were asked, only those are found: « du » never takes « dû » with it.
 */
export function hitsIn(spots: readonly Spot[], query: string, folds: Map<string, Fold>): Hit[] {
  if (!query.trim()) return [];
  const asked = plain(query);
  // A blank asked at an end is part of the words: « very », with its blank, taken away leaves none behind.
  const [before, after] = [/^\s/.test(query), /\s$/.test(query)];
  const hits: Array<Hit & { same: boolean }> = [];
  for (const spot of spots) {
    let words = folds.get(spot.text);
    if (!words) folds.set(spot.text, (words = fold(spot.text)));
    for (const one of findIn(0, words, query, Infinity)) {
      const start = one.start - (before ? 1 : 0);
      const end = one.end + (after ? 1 : 0);
      const found = spot.text.slice(Math.max(0, start), end);
      if ((before && !/^\s/.test(found)) || (after && (end > spot.text.length || !/\s$/.test(found)))) continue;
      hits.push({ spot, start, end, same: plain(found) === asked });
    }
  }
  return hits.some((hit) => hit.same) ? hits.filter((hit) => hit.same) : hits;
}

/* ───────── The words put in their place ───────── */

const isUpper = (text: string): boolean => text !== text.toLowerCase() && text === text.toUpperCase();

/** Asked in small letters, « client » is also « Client » and « CLIENT »: the new words keep the capitals of the old ones. */
export function like(found: string, query: string, by: string): string {
  if (query !== query.toLowerCase() || by !== by.toLowerCase()) return by;
  if (found.length > 1 && isUpper(found)) return by.toUpperCase();
  return isUpper(found.charAt(0)) ? by.charAt(0).toUpperCase() + by.slice(1) : by;
}

function putInBlock(block: Block, puts: Puts): Block {
  if (isText(block)) {
    const own = puts.get(block.id);
    if (!own) return block;
    const [next] = [...own].reverse().reduce((blocks, { start, end, text }) =>
      insertText(blocks, { anchor: { blockId: block.id, offset: start }, focus: { blockId: block.id, offset: end } }, text).blocks, [block] as Block[]);
    return next;
  }
  if (block.type === "image") {
    const own = puts.get(`${block.id}/caption`);
    return own ? { ...block, caption: written(block.caption ?? "", own) || undefined, author: "user" } : block;
  }
  let table = block;
  for (const row of rowsOf(block.rows.length)) {
    for (let col = 0; col < widthOf(block); col += 1) {
      const own = puts.get(`${block.id}/${row}:${col}`);
      if (own) table = setCell(table, row, col, written(cellAt(block, row, col), own));
    }
  }
  return table;
}

const opsOfBlocks = (blocks: readonly Block[], puts: Puts): DocOp[] =>
  blocks.flatMap((block): DocOp[] => {
    const next = putInBlock(block, puts);
    return next === block ? [] : [{ op: "replace_block", blockId: block.id, block: next }];
  });

/** A text stays a text, even « 0123 »; when all of it is replaced, the new words are read as if they were typed. */
function putInCell(cell: Cell, puts: readonly Put[], locale: LocaleCode): Cell | null {
  const shown = cellText(cell, locale);
  const text = written(shown, puts);
  const all = puts.length === 1 && puts[0].start === 0 && puts[0].end === shown.length;
  if (typeof cell.value !== "string" || cell.format === "date" || all || !text) return typed(cell, text, locale);
  // It is no longer what was read in the file.
  const { from: _from, ...rest } = cell;
  return { ...rest, value: text, author: "user" };
}

/** The ops that write `by` over these hits. What is calculated is left out. */
export function replaceOps(content: DocContent, hits: readonly Hit[], query: string, by: string, locale: LocaleCode): DocOp[] {
  const puts: Puts = new Map();
  for (const { spot, start, end } of hits) {
    if (spot.fixed) continue;
    const put = { start, end, text: like(spot.text.slice(start, end), query, by) };
    const own = puts.get(spot.key);
    if (own) own.push(put);
    else puts.set(spot.key, [put]);
  }
  if (!puts.size) return [];
  switch (content.kind) {
    case "text": return opsOfBlocks(content.blocks, puts);
    case "email": {
      const subject = puts.get("subject");
      return [...(subject ? [{ op: "set_email", subject: written(content.email.subject, subject) } as const] : []), ...opsOfBlocks(content.email.blocks, puts)];
    }
    case "slides":
      return content.slides.flatMap((slide): DocOp[] => {
        let touched = false;
        const next = eachLine(slide, (part, text) => {
          const own = puts.get(`${slide.id}/${part}`);
          touched ||= own !== undefined;
          return written(text, own);
        });
        return touched ? [{ op: "replace_slide", slideId: slide.id, slide: { ...next, author: "user" } }] : [];
      });
    case "sheet":
      return content.sheets.flatMap((sheet): DocOp[] => {
        const cells = sheet.rows.flatMap((line, row) => line.flatMap((cell, col) => {
          const own = puts.get(`${sheet.id}/${toA1(row, col)}`);
          return own ? [{ row, col, cell: putInCell(cell, own, locale) }] : [];
        }));
        const charts = sheet.charts.map((chart) => {
          const own = puts.get(`${sheet.id}/${chart.id}`);
          return own ? { ...chart, title: written(chart.title, own) } : chart;
        });
        const titled = charts.some((chart, i) => chart !== sheet.charts[i]);
        return [...(cells.length ? [setCells(sheet.id, cells)] : []), ...(titled ? [{ op: "set_charts", sheetId: sheet.id, charts } as const] : [])];
      });
    case "source": return [];
  }
}
