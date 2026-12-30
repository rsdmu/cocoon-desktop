import type { Brief, Fact, Span } from "../types.js";
import { agrees, type Placed } from "./match.js";
import { fold } from "./text.js";
import { CALLED, family, isYear, near, oneOf } from "./worked.js";

/** What nobody can work out is held whatever is asked. */
const NEVER_KNOWN: ReadonlySet<Fact["kind"]> = new Set(["email", "phone", "url"]);
/** A sum is asked for: then its figures have to come out of those of the request. */
const SUM = oneOf(
  "how (?:much|many)|split\\w*|shar(?:e|ed|ing)|divid\\w*|divided|total\\w*|sums?|add(?:ed|s)?|subtract\\w*|minus|plus|times|multipl\\w*|percent\\w*|discount\\w*|off|each|per|apiece|owes?|left|calculat\\w*|work out|costs?|pays?" +
    "|combien|partag\\w*|repart\\w*|divis\\w*|total\\w*|sommes?|addition\\w*|soustr\\w*|moins|fois|multipli\\w*|pour ?cent|rabais|remise|chacune?|chaque|doit|doivent|reste\\w*|calcul\\w*|coute\\w*|paie\\w*|paye\\w*|payer",
);
/** Its formula is not made of the figures alone: nobody holds what comes out. */
const BY_FORMULA = oneOf("interest|compound\\w*|mortgage|loan|convert\\w*|kilomet\\w*|celsius|fahrenheit|area|volume|circle|radius|interets?|composes?|hypotheque|pret|converti\\w*|superficie|cercle|rayon");
const ABOUT = oneOf("about|around|roughly|approximately|nearly|almost|environ|presque|a peu pres|pres de");
const EACH = oneOf("each|per|apiece|at|every|par|chaque|chacune?|a|la piece");
/** Weeks of a year, minutes of an hour: known without being given, where time is spoken of. They only multiply and divide. */
const OF_TIME = [7, 12, 24, 52, 60, 365];
const TIME = oneOf("minutes?|hours?|days?|weeks?|months?|years?|(?:week|month|year)ly|heures?|jours?|semaines?|mois|ans?|annees?");
/** With more figures than this, two steps would meet a wrong one by chance. */
const MOST = 12;

/**
 * A figure that is known. `money` is null when it may be of dollars: « the hall cost 340 dollars and the referee 95 ».
 * `from`: which of the given ones it is made of, for none serves twice: (340 + 95 + 15) ÷ 15 is no share of anything.
 */
interface Known {
  n: number; money: boolean | null; percent: boolean; from: number; scale?: boolean;
  /** Of what it is a count: « 20 chairs ». */
  of?: string;
  /** Chairs and tables together: a whole, and nothing more is made of it. */
  mixed?: boolean;
}
const isMoney = (f: Fact): boolean => f.kind === "money";
const figure = (f: Fact): boolean => f.value !== undefined && ["number", "money", "percent", "quantity"].includes(f.kind);
const mayBeMoney = (f: Fact): boolean => isMoney(f) || f.kind === "number";
const knownOf = (f: Fact, from: number): Known => ({ n: f.value!.n, money: isMoney(f) || (f.kind === "number" ? null : false), percent: f.kind === "percent", from });

/** Two figures and what can be made of them: dollars are not added to players, nor multiplied by dollars. */
function madeOf(a: Known, b: Known): Known[] {
  if (a.from & b.from || a.mixed || b.mixed) return [];
  const [x, y, from] = [a.n, b.n, a.from | b.from];
  if (a.percent && b.percent) return [x + y, Math.abs(x - y)].map((n) => ({ n, money: false, percent: true, from }));
  if (a.percent || b.percent) {
    const [rate, of] = a.percent ? [x / 100, b] : [y / 100, a];
    return of.scale ? [] : [rate, 1 - rate, 1 + rate].map((by) => ({ ...of, n: of.n * by, from }));
  }
  const out: Known[] = [];
  const isAlike = a.money === null || b.money === null || a.money === b.money;
  const money = a.money ?? b.money;
  if (isAlike && !a.scale && !b.scale) {
    const both = { money, percent: false, from };
    if (a.of && b.of && a.of !== b.of) out.push({ ...both, n: x + y, mixed: true });
    else out.push({ ...both, n: x + y, of: a.of ?? b.of }, { ...both, n: Math.abs(x - y), of: a.of ?? b.of });
  }
  if (!(a.money && b.money)) out.push({ n: x * y, money: a.money || b.money || money, percent: false, from });
  for (const [p, q] of [[a, b], [b, a]] as const) {
    if (!q.n || (q.money && p.money === false)) continue;
    out.push({ n: p.n / q.n, money: q.money ? false : p.money, percent: false, from });
    if (isAlike && !q.scale && !p.scale) out.push({ n: (p.n / q.n) * 100, money: false, percent: true, from });
  }
  return out;
}

const decimals = (f: Fact): number => /[.,](\d{1,2})(?!\d)/.exec(f.raw)?.[1]!.length ?? 0;
/** « $29.67 » for 29.666…; « 30 » only where it says « about ». A plain number may be of dollars. */
function fits(fact: Fact, isRound: boolean): (one: Known) => boolean {
  const [n, places, inPercent, inMoney] = [Math.abs(fact.value!.n), decimals(fact), fact.kind === "percent", isMoney(fact)];
  const by = places ? 0.5 / 10 ** places + 1e-9 : isRound ? 0.5 : 1e-6 * Math.max(1, n);
  return (one) => Math.abs(n - one.n) <= by && one.percent === inPercent && !(inMoney && one.money === false);
}

const sum = (all: ReadonlyArray<{ n: number }>): number => all.reduce((n, one) => n + one.n, 0);

/** « 95 », « 147 for food »: not « 15 players ». */
const isAmount = (f: Fact, part: string): boolean =>
  isMoney(f) || (f.kind === "number" && !/^\s+(?!(?:for|and|on|in|to|from|at|each|per|pour|et|en|a|chacune?|de)\b)[a-z]/.test(fold(part.slice(part.indexOf(f.raw) + f.raw.length))));

/** « 20 chairs at 12.50 each »: a price, though nobody wrote its sign. */
const isPrice = (f: Fact, request: string): boolean => {
  const at = f.span?.start ?? request.indexOf(f.raw);
  return f.kind === "number" && /(?:^|\s)(?:at|a)\s$/.test(fold(request.slice(0, at))) && /^\s(?:each|apiece|per|chacune?|la piece|an? |l'|de l')/.test(fold(request.slice(at + f.raw.length)));
};

/** What the request gives, and what stands in it without being written: each line of an order, all the dollars, all the hours. */
function givenIn(request: string, own: Fact[]): Known[] {
  const known = own.map((f, i): Known => {
    if (isPrice(f, request)) return { ...knownOf(f, 1 << i), money: true };
    const isCount = f.kind === "number" && !isAmount(f, request.slice(Math.max(0, f.span?.start ?? request.indexOf(f.raw))));
    return { ...knownOf(f, 1 << i), ...(isCount ? { money: false, of: fold(f.label ?? "").split(" ")[0]!.replace(/s$/, "") } : {}) };
  });
  let next = own.length;
  /** All of them, and what each has when it is shared between as many. */
  const wholeOf = (n: number, count: number, money: boolean | null): void => {
    const from = 1 << next++;
    known.push({ n, money, percent: false, from }, { n: n / count, money, percent: false, from });
  };
  const alike = new Map<string, Known[]>();
  own.forEach((f, i) => f.kind !== "percent" && alike.set(`${family(f)} ${isMoney(f) ? "" : f.label}`, [...(alike.get(`${family(f)} ${isMoney(f) ? "" : f.label}`) ?? []), known[i]!]));
  // The whole of several things of one kind stands by itself: each has a share of it.
  for (const some of alike.values()) if (some.length > 1) wholeOf(sum(some), some.length, some[0]!.money);
  let at = 0;
  const lines = request.split(/[,;:.](?!\d)|(?<=\s)(?:and|et|plus|less|moins)(?=\s)/).flatMap((part) => {
    const here: Fact[] = [];
    // Each stands after the one before: « Ben 148 for food » does not hold the 148 of Cleo too.
    for (let from = 0, i; own[at] && (i = part.indexOf(own[at]!.raw, from)) >= 0; at += 1) {
      here.push(own[at]!);
      from = i + own[at]!.raw.length;
    }
    const counted = here.filter((f) => f.kind !== "percent");
    if (counted.length === 2 && EACH.test(fold(part)) && mayBeMoney(counted[1]!)) return [{ n: counted[0]!.value!.n * counted[1]!.value!.n }];
    return counted.length === 1 && isAmount(counted[0]!, part) ? [{ n: counted[0]!.value!.n }] : [];
  });
  if (lines.length > 1) wholeOf(sum(lines), lines.length, null);
  return known;
}

type Sign = "+" | "-" | "×" | "÷";
const SIGN = /^([^\d=\n]{0,14}?)(?:([-−–+×*÷/])|(?<=[\s\d])(x)(?=\s)|(\\times)|(\\div)|(\}\{))([^\d=\n]{0,14})$/;
const count = (text: string, mark: string): number => text.split(mark).length - 1;

/** The value of a calculation, by its figures, its signs and its parentheses; nothing when they do not go together. */
function valueOf(tokens: Array<number | Sign | "(" | ")">): number | undefined {
  let at = 0;
  const factor = (): number => {
    const one = tokens[at++];
    if (typeof one === "number") return one;
    if (one !== "(") return NaN;
    const inside = all();
    return tokens[at++] === ")" ? inside : NaN;
  };
  const product = (): number => {
    let n = factor();
    while (tokens[at] === "×" || tokens[at] === "÷") n = tokens[at++] === "×" ? n * factor() : n / factor();
    return n;
  };
  const all = (): number => {
    let n = product();
    while (tokens[at] === "+" || tokens[at] === "-") n = tokens[at++] === "+" ? n + product() : n - product();
    return n;
  };
  const n = all();
  return at === tokens.length && Number.isFinite(n) ? n : undefined;
}

/** « 10 / 40 × $2400 = $600 »: what the calculation written before a figure gives; nothing when none stands there. */
function written(one: Placed, all: Placed[], draft: string): number | undefined {
  let at = all.indexOf(one) - 1;
  if (at < 1) return undefined;
  const last = /^([^\d\n=≈]{0,12})[=≈][^\d\n=]{0,8}$/.exec(draft.slice(all[at]!.span.end, one.span.start));
  if (!last) return undefined;
  const number = ({ fact }: Placed): number => (fact.value?.n ?? NaN) / (fact.kind === "percent" ? 100 : 1);
  const closed = (text: string): ")"[] => Array(count(text, ")")).fill(")");
  const opened = (text: string): "("[] => Array(count(text, "(")).fill("(");
  let tokens: Array<number | Sign | "(" | ")"> = [number(all[at]!), ...closed(last[1]!.replace("\\)", ""))];
  let signs = 0;
  for (; at > 0; at -= 1, signs += 1) {
    const [found, before = "", plain, x, times, divided, over, after = ""] = SIGN.exec(draft.slice(all[at - 1]!.span.end, all[at]!.span.start)) ?? [];
    if (found === undefined) break;
    const sign: Sign = x || times || (plain && "×*".includes(plain)) ? "×" : divided || over || (plain && "÷/".includes(plain)) ? "÷" : plain === "+" ? "+" : "-";
    tokens = [number(all[at - 1]!), ...closed(before), sign, ...opened(after), ...tokens];
  }
  const start = /[^\d\n=]{0,6}$/.exec(draft.slice(0, all[at]!.span.start))![0].replace("\\(", "");
  return signs ? valueOf([...opened(start), ...tokens]) : undefined;
}

const OPERATOR = String.raw`\s?[×÷*+]\s?|\sx\s|\s[-−–/]\s|(?<=\d)/(?=\d)|\s(?:times|multiplied by|divided by|plus|minus|fois|multiplies? par|divises? par|moins)\s`;
const A_NUMBER = String.raw`(?:\$\s?)?(?<![\d.,]|\d\s)(?:\d{1,3}(?:[,\s]\d{3})+(?:\.\d{1,2})?|\d{1,9}(?:[.,]\d{1,2})?)(?![\d,.]*\d)(?:\s?\$)?`;
const CALCULATION = new RegExp(`${A_NUMBER}(?:(?:${OPERATOR})${A_NUMBER})+`, "g");
const PART_OF = new RegExp(String.raw`(?<![\d.,])(\d{1,3}(?:[.,]\d{1,2})?)\s?(?:%|percent|per cent|pour ?cent)\s(?:of|de|du)\s(${A_NUMBER})`, "g");
const signOf = (text: string): Sign => (/[×*x]|times|multipli|fois/.test(text) ? "×" : /[÷/]|divi/.test(text) ? "÷" : /\+|plus/.test(text) ? "+" : "-");
const numberOf = (text: string): number => Number(text.replace(/[,\s](?=\d{3}(?!\d))|[$\s]/g, "").replace(",", "."));

/** « What is 17 times 6? », beside a file or not: what the calculations of the request itself give, worked out here. */
export function askedFor(brief: Brief): number[] {
  if (brief.task.kind !== "ask" && brief.task.kind !== "docqa") return [];
  const said = fold(brief.sources.filter(({ n }) => !n).map(({ text }) => text).join("\n"));
  const written = [...said.matchAll(CALCULATION)].flatMap(([one]) => {
    const signs = [...one.trim().matchAll(new RegExp(OPERATOR, "g"))];
    const numbers = one.trim().split(new RegExp(OPERATOR)).map(numberOf);
    const result = numbers.length === signs.length + 1 ? valueOf(numbers.flatMap((n, i) => (i ? [signOf(signs[i - 1]![0]), n] : [n]))) : undefined;
    return result === undefined ? [] : [result];
  });
  return [...written, ...[...said.matchAll(PART_OF)].map((m) => (numberOf(m[1]!) * numberOf(m[2]!)) / 100)];
}
/** Exactly, or to the cent: « 33.33 » for 100 ÷ 3, and not « 33 ». */
export const isAskedFor = (fact: Fact, results: number[]): boolean =>
  figure(fact) && fact.kind !== "percent" && results.some((n) => Math.abs(n - fact.value!.n) <= (decimals(fact) ? 0.5 / 10 ** decimals(fact) : 0) + 1e-9);

/**
 * The figures of an answer that nothing holds against it, when no file was given. What one knows, the days of a leap year,
 * is in no request. But when a sum is asked for, a figure has to come out of those that are given, in two steps at most from
 * them or from what the answer worked out already; and a calculation that is written out has to be right.
 */
export function freed(brief: Brief, facts: Fact[], all: Placed[], draft: string): ReadonlySet<Placed> | null {
  if (brief.task.kind !== "ask" || brief.sources.some(({ n }) => n)) return null;
  const request = brief.sources.map(({ text }) => text).join("\n");
  const said = fold(request);
  const own = [...new Map(facts.filter((f) => f.from === "request" && figure(f) && !isYear(f)).map((f) => [`${f.span?.start ?? f.raw}`, f])).values()];
  const held = all.filter(({ fact }) => figure(fact));
  const free = new Set(all.filter(({ fact }) => !figure(fact) && !NEVER_KNOWN.has(fact.kind)));
  const results = new Map(held.map((one) => [one, written(one, all, draft)]));
  const isWrong = (one: Placed): boolean => {
    const result = results.get(one);
    if (result === undefined) return false;
    const n = one.fact.value!.n;
    return ![result, result * 100].slice(0, one.fact.kind === "percent" ? 2 : 1).some((by) => Math.abs(by - n) <= 0.5 / 10 ** decimals(one.fact) + 1e-6);
  };
  const open = held.filter((one) => !isWrong(one));
  if (!SUM.test(said) || BY_FORMULA.test(said) || own.length < 2 || own.length > MOST) {
    for (const one of open) free.add(one);
    return free;
  }
  const given = givenIn(request, own);
  const scales = TIME.test(said) ? OF_TIME.map((n): Known => ({ n, money: false, percent: false, from: 0, scale: true })) : [];
  const roundAt = ({ span }: Placed): boolean => ABOUT.test(fold(draft.slice(Math.max(0, span.start - 24), span.start))) || /≈\W*$/.test(draft.slice(0, span.start));
  const waiting = new Set(open.filter((one) => results.get(one) === undefined));
  const base: Known[] = [];
  const found = open.filter((one) => !waiting.has(one));
  const lookIn = (reach: Known[]): void => {
    for (const one of waiting) {
      if (!reach.some(fits(one.fact, roundAt(one)))) continue;
      waiting.delete(one);
      found.push(one);
    }
  };
  /** A figure that is known, and what it makes with each of the others. */
  const learn = (one: Known): Known[] => {
    const made = [...base, ...scales].flatMap((other) => madeOf(one, other));
    base.push(one);
    return [one, ...made];
  };
  const first = given.flatMap(learn);
  lookIn(first);
  if (waiting.size) lookIn([...new Map(first.flatMap((a) => [...given, ...scales].flatMap((b) => madeOf(a, b))).map((one) => [`${one.n.toFixed(4)}${one.money}${one.percent}`, one])).values()]);
  // What the answer worked out is a figure like those that were given, and may serve again.
  for (let one = found.shift(); one; one = found.shift()) {
    free.add(one);
    if (!waiting.size) continue;
    lookIn(learn(knownOf(one.fact, 0)));
    // A total stands under its lines: three of them or more, up to it.
    for (const total of waiting) {
      const before = held.slice(0, held.indexOf(total)).filter((other) => free.has(other) && mayBeMoney(other.fact) === mayBeMoney(total.fact)).map(({ fact }) => fact.value!);
      const isTotal = fits(total.fact, false);
      if (before.some((_, k) => before.length - k > 2 && isTotal({ n: sum(before.slice(k)), money: null, percent: false, from: 0 }))) waiting.delete(total), found.push(total);
    }
  }
  return free;
}

/** With all the figures of a file two of them meet a wrong total by chance: these words count only for the parts that are named. */
const ADDS_UP = oneOf("add(?:s|ed|ing)? up|adding|plus|additionn\\w*|cumul\\w*");
/**
 * « Boxes are $76, tape is $18 and covers are $54, so they add up to $148 »: the answer to a question on a file names the
 * parts, each is in the file, and the total is theirs. Or it writes the calculation, or gives the number of each part.
 */
export function totalled(one: Placed, all: Placed[], facts: Fact[], brief: Brief, draft: string, sentence: Span): boolean {
  const { fact } = one;
  const own = family(fact);
  if (brief.task.kind !== "docqa" || !fact.value || !own || fact.kind === "percent") return false;
  const known = (f: Fact): boolean => facts.some((other) => agrees(f, other));
  const isTotal = (parts: Fact[]): boolean => parts.length > 1 && near(sum(parts.map((f) => f.value!)), fact.value!.n);
  const parts = all.filter((p) => p !== one && p.fact.value && family(p.fact) === own && known(p.fact));
  const result = written(one, all, draft);
  if (result !== undefined && near(result, fact.value.n)) return parts.length > 1;
  const words = draft.slice(sentence.start, sentence.end);
  const says = (text: string): boolean => CALLED.test(fold(text)) || ADDS_UP.test(fold(text));
  if (!says(words) && !says(brief.sources.filter(({ n }) => !n).map(({ text }) => text).join("\n"))) return false;
  const here = parts.filter(({ span }) => span.start >= sentence.start && span.end <= sentence.end);
  if ([parts, here, parts.filter(({ span }) => span.end <= one.span.start)].some((some) => isTotal(some.map((p) => p.fact)))) return true;
  const cited = new Set([...words.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])));
  const held = brief.sources.filter(({ n }) => n > 0 && cited.has(n)).map(({ text }) => facts.filter((f) => f.from === "source" && f.value && family(f) === own && f.sentence && text.includes(f.sentence)));
  return held.length === cited.size && held.every((some) => new Set(some.map((f) => f.value!.n)).size === 1) && isTotal(held.map((some) => some[0]!));
}
