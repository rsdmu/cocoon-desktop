import { newId, type DocOp, type LocaleCode, type Slide } from "@cocoon/shared";
import type { Over } from "./deck.js";
import { ownName } from "./deckTable.js";
import { fold } from "./language.js";

/** The number of slides a person asks for, and a deck of that number. */
const NUMBERS = ["", "", "two|deux", "three|trois", "four|quatre", "five|cinq", "six", "seven|sept", "eight|huit", "nine|neuf", "ten|dix"];
const COUNTED = new RegExp(`\\b(\\d{1,2}|${NUMBERS.filter(Boolean).join("|")})[\\s-]+(?:slides?|diapos?|diapositives?)\\b`, "g");
const MOST_BEFORE = /\b(?:max(?:imum)?(?: of| de)?|at most|up to|(?:no|not) more than|au plus|pas plus de|jusqu'a)$/;
const MOST_AFTER = /^[\s,(]*(?:max|at most|or (?:less|fewer)|tops|au (?:plus|max)|ou moins)/;
const LOOSE = new RegExp(`\\b(?:about|around|roughly|environ|autour de|(?:\\d+|${NUMBERS.filter(Boolean).join("|")}) ?(?:to|or|and|a|ou|et|-|–))$`);

export interface Count {
  slides: number;
  /** « At most », and not « exactly ». */
  most: boolean;
}

/** How many slides the person wants. Nothing for « about 8 », for two counts, or when a title page may come on top. */
export function countWanted(request: string): Count | null {
  const text = fold(request).replace(/’/g, "'");
  const all = [...text.matchAll(COUNTED)];
  if (all.length !== 1 || /\b(?:plus|and|with|et|avec)\b.{0,16}\b(?:title|titre)\b/.test(text)) return null;
  const [found, number = ""] = all[0]!;
  const count = Number(number) || NUMBERS.findIndex((words) => words.split("|").includes(number));
  const [before, after] = [text.slice(0, all[0]!.index).trimEnd(), text.slice(all[0]!.index + found.length)];
  return count < 2 || count > 20 || LOOSE.test(before) ? null : { slides: count, most: MOST_BEFORE.test(before) || MOST_AFTER.test(after) };
}

/** « 7 slides max » said again as a rule. */
export function slideCount(request: string, locale: LocaleCode): string[] {
  const wanted = countWanted(request);
  if (!wanted) return [];
  const { slides, most } = wanted;
  return [locale === "fr" ? `${most ? "Au plus" : "Exactement"} ${slides} lignes SLIDE, la page de titre comprise.` : `${most ? "At most" : "Exactly"} ${slides} SLIDE lines, the title slide included.`];
}

/** The person said how many slides: « about 8 » leaves room for one more. */
export function countAsked(request: string): boolean {
  const text = fold(request).replace(/’/g, "'");
  return [...text.matchAll(COUNTED)].some((m) => !LOOSE.test(text.slice(0, m.index).trimEnd()));
}

/** More than this in one sentence is not read. */
const MOST_SAID = 6;

/** « Prices (a table of 6 rows) »: what is not in the deck `slides`, for the person. A table or points that went over several slides are said once. */
export function saysOver(over: Slide[], locale: LocaleCode, slides: Slide[] = []): string {
  const fr = locale === "fr";
  const many = (n: number, one: string, more: string): string => `${n} ${n === 1 ? one : more}`;
  const name = (title: string): string => title.replace(/ \((?:suite|continued)\)$/, "");
  const key = ({ id, title, table, chart }: Slide): string => JSON.stringify([name(title), table ? table.headers : chart ? id : ""]);
  const begun = new Set(slides.filter((one) => one.table).map(key));
  const parts = new Map<string, Slide[]>();
  for (const slide of over) parts.set(key(slide), [...(parts.get(key(slide)) ?? []), slide]);
  const said = [...parts].map(([of, all]) => {
    const [{ title, table, chart }] = all as [Slide];
    const rows = all.reduce((sum, one) => sum + (one.table?.rows.length ?? 0), 0);
    const points = all.reduce((sum, one) => sum + one.bullets.length, 0);
    const what = table && begun.has(of) ? (fr ? many(rows, "autre ligne", "autres lignes") : many(rows, "more row", "more rows"))
      : table ? (fr ? `un tableau de ${many(rows, "ligne", "lignes")}` : `a table of ${many(rows, "row", "rows")}`)
      : chart ? (fr ? "un graphique" : "a chart") : many(points, "point", "points");
    return `${name(title)} (${what})`;
  });
  const more = said.length - MOST_SAID;
  return [...said.slice(0, MOST_SAID), ...(more > 0 ? [fr ? `et ${many(more, "autre", "autres")}` : `and ${more} more`] : [])].join("; ");
}

const MAX_TITLE = 70;
const plain = (slide: Slide): boolean => !slide.table && !slide.chart && !slide.bulletsRight && slide.bullets.length > 0 && slide.bullets.length <= 5;

/** Two short slides of words side by side on one; the shortest two that follow each other. */
function joined(slides: Slide[]): DocOp[] {
  const pairs = slides.slice(1, -1).flatMap((one, i) => {
    const next = slides[i + 2]!;
    const title = `${one.title} / ${next.title}`;
    return plain(one) && plain(next) && title.length <= MAX_TITLE ? [{ one, next, title, size: one.bullets.length + next.bullets.length }] : [];
  });
  const [best] = pairs.sort((a, b) => a.size - b.size);
  if (!best) return [];
  const { one, next, title } = best;
  return [
    { op: "replace_slide", slideId: one.id, slide: { ...one, layout: "two_columns", title, bulletsRight: next.bullets, notes: [one.notes, next.notes].filter(Boolean).join("\n") } },
    { op: "delete_slide", slideId: next.id },
  ];
}

/** A chart or a table with a name of its own, under points that say something else, gets its own slide. */
function parted(slides: Slide[]): DocOp[] {
  const all = slides.slice(1).flatMap((slide) => {
    const name = ownName(slide);
    return name && name !== slide.title && slide.bullets.length > 1 ? [{ slide, name }] : [];
  });
  const { slide, name } = all.find((one) => one.slide.chart) ?? all[0] ?? {};
  if (!slide || !name) return [];
  const { table, chart, ...words } = slide;
  return [
    { op: "replace_slide", slideId: slide.id, slide: { ...words, layout: "content" } },
    { op: "insert_slide", afterId: slide.id, slide: { id: newId("s"), layout: slide.layout, title: name, bullets: [], notes: "", author: "cocoon", ...(table ? { table } : {}), ...(chart ? { chart } : {}) } },
  ];
}

const drawn = (slide: Slide): boolean => Boolean(slide.table ?? slide.chart);
const MAX_POINTS = 8;

/** What came after a slide, or went on from it, does so from another one: the first has gone into it. */
function goOnFrom(over: Over[], gone: string, own: string): void {
  for (const one of over) {
    if (one.after === gone) one.after = own;
    if (one.rest === gone) one.rest = own;
  }
}

/** Points that had no room beside a table or a chart: back on their slide when it draws nothing any more. */
function back(slides: Slide[], over: Over[]): DocOp[] {
  for (const [i, { after, slide }] of over.entries()) {
    const own = slides.find((one) => one.id === after);
    if (!own || drawn(slide) || drawn(own) || own.bulletsRight || own.bullets.length + slide.bullets.length > MAX_POINTS) continue;
    over.splice(i, 1);
    goOnFrom(over, slide.id, own.id);
    return [{ op: "replace_slide", slideId: own.id, slide: { ...own, bullets: [...own.bullets, ...slide.bullets] } }];
  }
  return [];
}

/** What had no room gets a slide of its own, after the one it follows. Rows that go on may have none yet: it is then after theirs. */
function added(slides: Slide[], over: Over[], fits: (one: Over) => boolean): DocOp[] {
  const place = (after: string): string | undefined => {
    if (slides.some((one) => one.id === after)) return after;
    const rows = over.find(({ slide, rest }) => rest && slide.id === after);
    return rows && place(rows.after);
  };
  const at = over.findIndex((one) => fits(one) && place(one.after));
  if (at < 0) return [];
  const afterId = place(over[at]!.after)!;
  return [{ op: "insert_slide", afterId, slide: over.splice(at, 1)[0]!.slide }];
}

/** One step towards the number that was asked for; nothing when it is there, or cannot be reached without loss. */
export function towards(slides: Slide[], { slides: wanted, most }: Count, over: Over[] = []): DocOp[] {
  const again = back(slides, over);
  if (again.length || slides.length === wanted) return again;
  if (slides.length > wanted) return joined(slides);
  // A table or a chart that had no room comes first, then a few points. The rows that go on can stay with the others: they come last.
  const goesOn = over.some((one) => one.rest);
  for (const step of [() => added(slides, over, (one) => drawn(one.slide) && !one.rest), () => (most || goesOn ? [] : parted(slides)), () => added(slides, over, (one) => !one.rest), () => added(slides, over, () => true)]) {
    const ops = step();
    if (ops.length) return ops;
  }
  return [];
}

/** The rows of a long table that got no slide of their own stay under the others: a full slide says more than one without them. */
export function rejoined(slides: Slide[], over: Over[]): DocOp[] {
  for (const [i, { slide, rest }] of over.entries()) {
    const own = slides.find((one) => one.id === rest);
    if (!own?.table || !slide.table) continue;
    over.splice(i, 1);
    goOnFrom(over, slide.id, own.id);
    return [{ op: "replace_slide", slideId: own.id, slide: { ...own, table: { ...own.table, rows: [...own.table.rows, ...slide.table.rows] } } }];
  }
  return [];
}
