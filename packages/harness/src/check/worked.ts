import type { Fact, TaskKind } from "../types.js";
import { fold } from "./text.js";

/** Work in which a figure may be worked out: nobody asks a summary or a translation to count. */
const COUNTS: ReadonlySet<TaskKind> = new Set<TaskKind>(["docqa", "ask", "email", "letter", "report"]);
/** With more figures than this, three of them meet a wrong one by chance. */
const FEW = 6;
const FELL = /\b(?:fell|fall(?:s|en|ing)?|drop(?:s|ped)?|declin\w+|decreas\w+|down|lower|lost|loss|less|baiss\w+|recul\w*|diminu\w+|chut\w+|repli|moins|perd\w*|perte)\b/;
/** A table says it once, above its figures: « in millions of dollars ». */
const HEADED = /\b(?:in|en) (thousands|millions|billions|milliers|millions|milliards)\b/g;
const SCALE: Record<string, number> = { thousands: 1e3, milliers: 1e3, millions: 1e6, billions: 1e9, milliards: 1e9 };

const near = (a: number, b: number): boolean => Math.abs(Math.abs(a) - Math.abs(b)) < 1e-6 * Math.max(1, Math.abs(b));
const isYear = (f: Fact): boolean => f.kind === "number" && !f.label && /^(?:19|20)\d\d$/.test(f.raw.trim());

/** Dollars are taken from dollars and people from people. */
function family(fact: Fact): string | undefined {
  if (fact.kind === "money") return `money ${fact.value?.currency === "CAD" || fact.value?.currency === "USD" ? "$" : fact.value?.currency}`;
  if (fact.kind === "percent") return "percent";
  return fact.kind === "number" || fact.kind === "quantity" ? "count" : undefined;
}

const distinct = (facts: Fact[]): number[] => [...new Set(facts.flatMap((f) => (f.value ? [f.value.n] : [])))];

/** A sum or a difference of two figures; of three when there are few. */
function added(n: number, values: number[]): boolean {
  const pairs = values.flatMap((a, i) => values.slice(i + 1).flatMap((b) => [a - b, a + b]));
  if (pairs.some((x) => near(x, n))) return true;
  return values.length <= FEW && values.some((a, i) => values.some((b, j) => j > i && values.some((c, k) => k !== i && k !== j && (near(c - a - b, n) || (k > j && near(a + b + c, n))))));
}

/**
 * A figure that is not written in the sources but follows from them is an answer, not an invention:
 * a sum, a difference, so many at such a price, a fall given without its minus sign, a figure of a
 * table « in millions ». `sentence` is the one of the draft.
 */
export function worked(fact: Fact, facts: Fact[], kind: TaskKind, sentence: string, sources: string): boolean {
  const n = fact.value?.n;
  const own = family(fact);
  if (!n || !own) return false;
  const given = facts.filter((f) => f.from === "source" && !isYear(f));
  if (FELL.test(fold(sentence)) && given.some((f) => family(f) === own && f.value?.n === -n)) return true;
  const scales = [...fold(sources).matchAll(HEADED)].map((m) => SCALE[m[1]]);
  if (own !== "percent" && scales.some((by) => given.some((f) => f.kind === "number" && f.value && near(f.value.n * by, n)))) return true;
  if (!COUNTS.has(kind)) return false;
  if (added(n, distinct(given.filter((f) => family(f) === own)))) return true;
  if (fact.kind !== "money") return false;
  // The person often says how many: « I bring five crates ».
  const counts = distinct(facts.filter((f) => family(f) === "count" && !isYear(f))).filter((c) => Number.isInteger(c) && c > 1);
  return given.some((f) => family(f) === own && counts.some((c) => near(f.value!.n * c, n)));
}
