import { newId, type DocOp, type LocaleCode, type Slide } from "@cocoon/shared";
import { ownName } from "./deckTable.js";
import { fold } from "./language.js";

/** The number of slides a person asks for, and a deck of that number. */
const NUMBERS = ["", "", "two|deux", "three|trois", "four|quatre", "five|cinq", "six", "seven|sept", "eight|huit", "nine|neuf", "ten|dix"];
const COUNTED = new RegExp(`(?<![-–])\\b(\\d{1,2}|${NUMBERS.filter(Boolean).join("|")})[\\s-]+(?:slides?|diapos?|diapositives?)\\b`, "g");
const MOST_BEFORE = /\b(?:max(?:imum)?(?: of| de)?|at most|up to|(?:no|not) more than|au plus|pas plus de|jusqu'a)$/;
const MOST_AFTER = /^[\s,(]*(?:max|at most|or (?:less|fewer)|tops|au (?:plus|max)|ou moins)/;
const LOOSE = /\b(?:about|around|roughly|environ|autour de|\d+ (?:to|or|a|ou))$/;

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
    return name && slide.bullets.length > 1 ? [{ slide, name }] : [];
  });
  const { slide, name } = all.find((one) => one.slide.chart) ?? all[0] ?? {};
  if (!slide || !name) return [];
  const { table, chart, ...words } = slide;
  return [
    { op: "replace_slide", slideId: slide.id, slide: { ...words, layout: "content" } },
    { op: "insert_slide", afterId: slide.id, slide: { id: newId("s"), layout: slide.layout, title: name, bullets: [], notes: "", author: "cocoon", ...(table ? { table } : {}), ...(chart ? { chart } : {}) } },
  ];
}

/** One step towards the number that was asked for; nothing when it is there, or cannot be reached without loss. */
export function towards(slides: Slide[], { slides: wanted, most }: Count): DocOp[] {
  if (slides.length > wanted) return joined(slides);
  return slides.length < wanted && !most ? parted(slides) : [];
}
