import type { Brief, Fact, TaskKind } from "../types.js";
import { fold, stems } from "./text.js";

/** Work in which a figure may be worked out: nobody asks a summary or a translation to count. */
const COUNTS: ReadonlySet<TaskKind> = new Set<TaskKind>(["docqa", "ask", "email", "letter", "report"]);
/** With more figures than this, three of them meet a wrong one by chance. */
const FEW = 6;

export const oneOf = (words: string): RegExp => new RegExp(`(?<![a-z])(?:${words})(?![a-z])`);
/** Without one of these, in the sentence or in the question, a sum is an accident: « the deposit is $95 ». */
export const CALLED = oneOf("less|fewer|more|below|above|short|shortfall|gap|differ\\w*|remain\\w*|left|leftover|leaves?|balance|reconcil\\w*|unexplained|total\\w*|sum|altogether|together|combined|in all|de moins|de plus|en moins|en plus|ecart|manque\\w*|differ\\w*|rest(?:e|ent|era|erait|ant|ants)|solde|en tout|somme|ensemble");
const FELL = oneOf("fell|fall(?:s|en|ing)?|drop(?:s|ped)?|declin\\w+|decreas\\w+|down|lower|lost|loss|less|baiss\\w+|recul\\w*|diminu\\w+|chut\\w+|repli|moins|perd\\w*|perte");
const EACH = oneOf("each|per|apiece|every|par|chaque|chacune?");
/** A table says it once, above its figures: « in millions of dollars ». */
const HEADED = /(?<![a-z])(?:in|en) (thousands|millions|billions|milliers|milliards)(?![a-z])/g;
const SCALE: Record<string, number> = { thousands: 1e3, milliers: 1e3, millions: 1e6, billions: 1e9, milliards: 1e9 };

export const near = (a: number, b: number): boolean => Math.abs(Math.abs(a) - Math.abs(b)) < 1e-6 * Math.max(1, Math.abs(b));
export const isYear = (f: Fact): boolean => f.kind === "number" && !f.label && /^(?:19|20)\d\d$/.test(f.raw.trim());

/** Dollars are taken from dollars, days from days. */
export function family(fact: Fact): string | undefined {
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
/** What is counted. In « 1.8 thousand below » the word after the figure is no thing. */
const thing = (f: Fact): string => (f.label && !CALLED.test(fold(f.label)) ? f.label : "");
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

/**
 * A figure that is not written in the sources but follows from them is an answer, not an invention:
 * a sum or a difference that is called one, so many at such a price, a fall given without its minus
 * sign, a figure of a table « in millions ». `sentence` is the one of the draft.
 */
export function worked(fact: Fact, facts: Fact[], brief: Brief, sentence: string): boolean {
  const n = fact.value?.n;
  const own = family(fact);
  if (!n || !own) return false;
  // What the person told before is as good as a source.
  const given = [...facts.filter((f) => f.from === "source"), ...(brief.told?.facts ?? [])].filter((f) => f.value && !isYear(f));
  const same = given.filter((f) => family(f) === own);
  const said = fold(sentence);
  if (FELL.test(said) && same.some((f) => f.value!.n === -n)) return true;
  const textOf = (sources: Brief["sources"]): string => fold(sources.map((s) => s.text).join("\n"));
  const scales = [...textOf(brief.sources.filter((s) => s.n)).matchAll(HEADED)].map((m) => SCALE[m[1]]);
  if (own !== "percent" && scales.some((by) => given.some((f) => f.kind === "number" && near(f.value!.n * by, n)))) return true;
  if (!COUNTS.has(brief.task.kind)) return false;
  if (fact.kind === "money" && priced(fact, same, [...facts, ...(brief.told?.facts ?? [])])) return true;
  const asked = CALLED.test(textOf(brief.sources.filter((s) => !s.n)));
  const called = CALLED.test(said);
  return (called || asked) && added(fact, same, called && asked);
}
