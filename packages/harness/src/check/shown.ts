import type { Fact, Span } from "../types.js";
import { agrees, type Placed } from "./match.js";
import { fold, holding } from "./text.js";
import { family, isYear, near, oneOf } from "./worked.js";

/** What a figure is called: a move in time, a comparison with the figure that comes after, or a gap that says no direction. */
type Way = "rose" | "fell" | "more" | "less" | "gap";
const WAYS: Array<[Way, RegExp]> = [
  ["rose", oneOf("rose|rises?|risen|rising|up|gain(?:s|ed)?|increas\\w*|grew|grow(?:s|n|ing|th)?|climb\\w*|hausse|augment\\w*|gagn\\w*|croissance|grimp\\w*|progress\\w*")],
  ["fell", oneOf("fell|fall(?:s|en|ing)?|drop(?:s|ped)?|declin\\w+|decreas\\w+|down|lost|loss|baiss\\w+|recul\\w*|diminu\\w+|chut\\w+|repli|perd\\w*|perte")],
  ["more", oneOf("above|over|more|exceed\\w*|de plus|au-dessus|depass\\w*|superieure?s?")],
  ["less", oneOf("below|under|less|fewer|short|de moins|en dessous|au-dessous|sous|inferieure?s?")],
  ["gap", oneOf("differ\\w*|gap|margin|variation|chang(?:e|ed|es)|ecart|marge")],
];
const POINTS = oneOf("points?");
/** « 38, against 41 before »: the order of writing is not the order of time. */
const TURNED = oneOf("from(?!.* to )|against|compar\\w*|instead|versus|vs|before|earlier|previous\\w*|last|ago|after|(?:is|are|now)\\b.*\\b(?:was|were)|contre|rapport|au lieu|plutot|avant|auparavant|preced\\w*|derni\\w*|apres|(?:est|sont)\\b.*\\betai(?:t|ent)");
/** With more figures than this side by side, two of them meet a wrong one by chance. */
const FEW = 5;

/** The word nearest to the figure says what it is. */
function wayOf(sentence: string, at: number): Way | undefined {
  const text = fold(sentence);
  const all = WAYS.flatMap(([way, words]) => [...text.matchAll(new RegExp(words, "g"))].map((m) => ({ way, far: m.index < at ? at - m.index - m[0].length : m.index - at })));
  return all.sort((a, b) => a.far - b.far)[0]?.way;
}

const MONTHS = /(?<![a-z])(?:(?:in|to|from|of|since|until|by) (?:march|may)|january|february|april|june|july|august|september|october|november|december|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)(?![a-z])/g;

/**
 * 1 when the two figures are told in the order of time, -1 when they are told the other way round, 0 when nobody can say.
 * Two amounts side by side, « costs of $100 and sales of $140 », are no move: it takes « from … to », « then » or two dates.
 */
function order(draft: string, where: Span, a: Span, b: Span): number {
  const text = draft.slice(where.start, where.end);
  const years = [...new Set([...text.matchAll(/(?<![\d$.,])(?:19|20)\d\d(?![\d.,]*\d|\s*[%$])/g)].map((m) => Number(m[0])))];
  if (years.length > 1) {
    const steps = new Set(years.slice(1).map((year, i) => Math.sign(year - years[i]!)));
    return steps.size > 1 ? 0 : [...steps][0]!;
  }
  if (TURNED.test(fold(text))) return 0;
  const [before, between] = [fold(draft.slice(where.start, a.start)), fold(draft.slice(a.end, b.start))];
  const fromTo = /(?:^|[^a-z])(?:from|de)[\s*_$]*$/.test(before) && /(?:^|[^a-z])(?:to|a)[\s*_$]*$/.test(between);
  const months = new Set([...fold(text).matchAll(MONTHS)].map((m) => m[0].replace(/^.* /, "")));
  return fromTo || months.size > 1 || /(?<![a-z])(?:then|puis|ensuite)(?![a-z])|→|->/.test(between) ? 1 : 0;
}

const rounding = (f: Fact): number => 0.5 / 10 ** (/[.,](\d+)/.exec(f.raw)?.[1]!.length ?? 0) + 1e-9;

/** « 167.0 − 162.5 = 4.5 », « 4.5 ÷ 162.5 ≈ 2.8 % »: a calculation written out. Its figures are held against the sources on their own. */
function calculated(one: Placed, all: Placed[], draft: string): boolean {
  const at = all.indexOf(one);
  const [a, b] = [all[at - 2], all[at - 1]];
  if (!a?.fact.value || !b?.fact.value || !/^[\s*_]*[=≈~][\s≈~*_]*$/.test(draft.slice(b.span.end, one.span.start))) return false;
  const sign = /^[\s*_]*([-−–+×x*÷/])[\s*_]*$/.exec(draft.slice(a.span.end, b.span.start))?.[1];
  if (!sign) return false;
  const [x, y] = [a.fact.value.n, b.fact.value.n];
  const result = "-−–".includes(sign) ? x - y : sign === "+" ? x + y : "÷/".includes(sign) ? (x / y) * (one.fact.kind === "percent" ? 100 : 1) : x * y;
  return Math.abs(result - one.fact.value!.n) <= rounding(one.fact);
}

const SCALES: Array<[number, RegExp]> = [[1e3, oneOf("thousands?|mille|milliers?")], [1e6, oneOf("millions?")], [1e9, oneOf("billions?|milliards?")]];
/** « From 52.4 to 53.1 million tonnes »: the scale is said once, close by. An amount of money always says its own. */
const scaled = (fact: Fact, facts: Fact[], beside: string): boolean =>
  fact.kind === "number" && SCALES.some(([by, word]) => word.test(fold(beside)) && facts.some((f) => f.value && f.kind !== "money" && f.kind !== "percent" && near(f.value.n, fact.value!.n * by)));

/** « −1.3 % » for a source that says « fell 1.3 % ». */
const signed = (fact: Fact, facts: Fact[]): boolean =>
  fact.value!.n < 0 && facts.some((f) => f.kind === fact.kind && f.value?.n === -fact.value!.n && wayOf(f.sentence, f.sentence.indexOf(f.raw)) === "fell");

/**
 * « From 41 to 38, a drop of 3 »: the answer shows the two figures, each is in the sources, and what it says
 * of them is right, the direction too. The person can check it at sight, so it is no invention.
 */
export function shown(one: Placed, all: Placed[], facts: Fact[], draft: string, sentences: Span[]): boolean {
  const own = holding(sentences, one.span);
  const { fact } = one;
  if (!own || !fact.value) return false;
  const known = (f: Fact): boolean => facts.some((other) => agrees(f, other));
  if (signed(fact, facts) || calculated(one, all, draft)) return true;
  const before = sentences[sentences.indexOf(own) - 1];
  const close = before && !draft.slice(before.end, own.start).includes("\n") ? { start: before.start, end: own.end } : own;
  if (scaled(fact, facts, draft.slice(close.start, close.end))) return true;
  const way = wayOf(draft.slice(own.start, own.end), one.span.start - own.start);
  if (!way) return false;
  const kindOf = (f: Fact): string => family(f)?.split(" ").slice(0, f.kind === "money" ? 2 : 1).join(" ") ?? "";
  const points = POINTS.test(fold(fact.label ?? ""));
  const fits = (f: Fact): boolean => (fact.kind === "percent" ? f.kind !== "percent" : kindOf(f) === kindOf(fact) || (points && f.kind === "percent"));
  return [own, close].some((where) => {
    const beside = all.filter((p) => p !== one && holding([where], p.span) && p.fact.value && kindOf(p.fact) && !isYear(p.fact) && fits(p.fact) && known(p.fact));
    if (beside.length > FEW) return false;
    const verdicts = beside.flatMap((a, i) => beside.slice(i + 1).flatMap((b) => (kindOf(a.fact) === kindOf(b.fact) ? [verdict(fact, a.fact, b.fact, way, order(draft, where, a.span, b.span))] : [])));
    return verdicts.includes(true) && !verdicts.includes(false);
  });
}

/** Whether a figure is what the two say, `a` written first; nothing when they give another figure. */
function verdict(fact: Fact, a: Fact, b: Fact, way: Way, time: number): boolean | undefined {
  const [x, y] = [a.value!.n, b.value!.n];
  const compared = way === "more" || way === "less";
  const base = compared || time < 0 ? y : x;
  if (fact.kind === "percent") {
    if (!base || (!time && !compared) || Math.abs(Math.abs(((x - y) / base) * 100) - Math.abs(fact.value!.n)) > rounding(fact)) return undefined;
  } else if (!near(x - y, fact.value!.n)) return undefined;
  if (way === "gap") return true;
  if (compared) return way === "more" ? x > y : x < y;
  return time * (way === "rose" ? y - x : x - y) > 0;
}
