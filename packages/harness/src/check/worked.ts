import type { Brief, Fact } from "../types.js";
import { fold, stems } from "./text.js";

/** With more figures than this, three of them meet a wrong one by chance. */
const FEW = 6;

const oneOf = (words: string): RegExp => new RegExp(`(?<![a-z])(?:${words})(?![a-z])`);
/** Without one of these, in the sentence or in the question, a sum is an accident: « the deposit is $95 ». */
const CALLED = oneOf("less|fewer|more|below|above|short|shortfall|gap|differ\\w*|subtract\\w*|minus|remain\\w*|left|leftover|leaves?|balance|reconcil\\w*|unexplained|total\\w*|sum(?! up)|altogether|together|combined|exceed\\w*|in all|de moins|de plus|en moins|en plus|ecart|manque\\w*|depass\\w*|superieure?s?|inferieure?s?|soustra\\w*|rest(?:e|ent|era|erait|ant|ants)|solde|en tout|somme|ensemble");
const FELL = oneOf("fell|fall(?:s|en|ing)?|drop(?:s|ped)?|declin\\w+|decreas\\w+|down|lower|lost|loss|less|baiss\\w+|recul\\w*|diminu\\w+|chut\\w+|repli|moins|perd\\w*|perte");
/** « Up by 47 », « une hausse de 17 »: a difference under another name. */
const ROSE = oneOf("rose|rises?|risen|rising|up|gain(?:s|ed)?|increas\\w*|grew|grow(?:s|n|ing|th)?|climb\\w*|higher|margin|residual|vari(?:ation|e|ed|es)|chang(?:e|ed|es)|hausse|augment\\w*|gagn\\w*|croissance|grimp\\w*|progress\\w*|marge");
const POINTS = oneOf("percentage points?|points? de pourcentage|points?");
const EACH = oneOf("each|per|apiece|every|par|chaque|chacune?");
/** A table says it once, above its figures: « in millions of dollars ». */
const HEADED = /(?<![a-z])(?:in|en) (thousands|millions|billions|milliers|milliards)(?![a-z])/g;
const SCALE: Record<string, number> = { thousands: 1e3, milliers: 1e3, millions: 1e6, billions: 1e9, milliards: 1e9 };

const near = (a: number, b: number): boolean => Math.abs(Math.abs(a) - Math.abs(b)) < 1e-6 * Math.max(1, Math.abs(b));
const isYear = (f: Fact): boolean => f.kind === "number" && !f.label && /^(?:19|20)\d\d$/.test(f.raw.trim());

/** Dollars are taken from dollars, days from days. */
function family(fact: Fact): string | undefined {
  const { currency, unit } = fact.value ?? {};
  if (fact.kind === "money") return `money ${currency === "CAD" || currency === "USD" ? "$" : currency}`;
  if (fact.kind === "percent") return "percent";
  return fact.kind === "number" || fact.kind === "quantity" ? `count ${unit ?? ""}` : undefined;
}

/** « Carte » and « cartes » are the same thing, though their stems differ by a letter. */
const share = (a: string, b: string): boolean => {
  const others = [...stems(b)];
  return [...stems(a)].some((x) => others.some((y) => x.startsWith(y) || y.startsWith(x)));
};
/** What is counted. In « 1.8 thousand below », « 4.8 points » and « 172.3 over those years » the word after the figure is no thing. */
const NO_THING = oneOf("points?|over|under|in|on|at|from|to|sur|dans|en|de|a|depuis");
const thing = (f: Fact): string => (f.label && !CALLED.test(fold(f.label)) && !NO_THING.test(fold(f.label).split(" ")[0]!) ? f.label : "");
/** Seats and tables are not added; a figure that stands without its word may be of either. */
const alike = (a: Fact, b: Fact): boolean => !thing(a) || !thing(b) || share(thing(a), thing(b));

/** A sum or a difference of two figures of the same thing; of three when that is allowed. */
function added(fact: Fact, same: Fact[], three: boolean): boolean {
  const n = fact.value!.n;
  const all = [...new Map(same.map((f) => [f.value!.n, f])).values()].filter((f) => alike(f, fact));
  return all.some((a, i) => all.some((b, j) => {
    if (j <= i || !alike(a, b)) return false;
    const [x, y] = [a.value!.n, b.value!.n];
    if (near(x - y, n) || near(x + y, n)) return true;
    return three && all.length <= FEW && all.some((c, k) => k !== i && k !== j && alike(a, c) && near(c.value!.n - x - y, n));
  }));
}

/** Five crates at $4 a crate: the price says of what it is, and so many of them are named. */
function priced(fact: Fact, prices: Fact[], facts: Fact[]): boolean {
  const counts = facts.filter((f) => f.kind === "number" && thing(f) && f.value && Number.isInteger(f.value.n) && f.value.n > 1);
  return prices.some((price) => EACH.test(fold(price.sentence))
    && counts.some((c) => near(price.value!.n * c.value!.n, fact.value!.n) && share(thing(c), price.sentence)));
}

const SCALED: Array<[number, RegExp]> = [[1e3, /thousand|mille|milliers/], [1e6, /million/], [1e9, /billion|milliard/]];

/** « From 184 to 189, about 2.7 % »: the change from one figure to another, rounded as it is written. */
function changed(fact: Fact, given: Fact[]): boolean {
  const wanted = Math.abs(fact.value!.n);
  const half = 0.5 / 10 ** (/[.,](\d+)/.exec(fact.raw)?.[1]!.length ?? 0) + 1e-9;
  const all = [...new Map(given.filter((f) => f.kind !== "percent" && family(f) && f.value!.n > 0).map((f) => [f.value!.n, f])).values()];
  // Among many figures, only those of one sentence are held against each other.
  return all.some((a) => all.some((b) => a !== b && (all.length <= FEW || a.sentence === b.sentence) && family(a) === family(b) && alike(a, b) && Math.abs((Math.abs(a.value!.n - b.value!.n) / b.value!.n) * 100 - wanted) <= half));
}

/**
 * A figure that is not written in the sources but follows from them is an answer, not an invention:
 * a sum or a difference that is called one, so many at such a price, a fall given without its minus
 * sign, a figure of a table « in millions ». `sentence` is the one of the draft.
 */
export function worked(fact: Fact, facts: Fact[], brief: Brief, sentence: string): boolean {
  const n = fact.value?.n;
  const own = family(fact);
  if (!n || !own) return false;
  const given = facts.filter((f) => f.from === "source" && f.value && !isYear(f));
  const same = given.filter((f) => family(f) === own);
  const said = fold(sentence);
  if (FELL.test(said) && same.some((f) => f.value!.n === -n)) return true;
  // The other way round: « −0.8 % » for a source that says « fell 0.8 % ».
  if (n < 0 && same.some((f) => f.value!.n === -n && FELL.test(fold(f.sentence)))) return true;
  // « June (30.8) », once the millions are said.
  if (own !== "percent" && facts.some((f) => f.value && f.from !== "computed" && family(f) === own && SCALED.some(([by, word]) => word.test(fold(f.raw)) && near(f.value!.n, n * by)))) return true;
  const textOf = (sources: Brief["sources"]): string => fold(sources.map((s) => s.text).join("\n"));
  const scales = [...textOf(brief.sources.filter((s) => s.n)).matchAll(HEADED)].map((m) => SCALE[m[1]]);
  if (own !== "percent" && scales.some((by) => given.some((f) => f.kind === "number" && near(f.value!.n * by, n)))) return true;
  // A translation says what is there.
  if (brief.task.kind === "translate") return false;
  const asked = CALLED.test(textOf(brief.sources.filter((s) => !s.n)));
  if (fact.kind === "money" && priced(fact, same, facts)) return true;
  const moved = ROSE.test(said) || FELL.test(said);
  const called = CALLED.test(said) || moved;
  // « How far below 30 tonnes? »: a figure of the question, held against the same thing in the sources.
  const lent = asked ? facts.filter((f) => f.from === "request" && f.value && !isYear(f) && family(f) === own && thing(f) && same.some((s) => thing(s) && share(thing(s), thing(f)))) : [];
  if (!called && !asked) return false;
  if (own === "percent" && changed(fact, given)) return true;
  if (own !== "percent" && POINTS.test(said) && added(fact, given.filter((f) => f.kind === "percent"), false)) return true;
  return added(fact, [...same, ...lent], CALLED.test(said) && asked);
}
