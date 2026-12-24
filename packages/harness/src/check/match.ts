import type { Brief, Fact, FactKind, Lang, Span } from "../types.js";
import type { Reader } from "./index.js";

/** What can be compared exactly. Names, owners and decisions are read by habit and only warn. */
const EXACT: ReadonlySet<FactKind> = new Set(["number", "money", "percent", "quantity", "date", "time", "code", "email", "phone", "url"]);
export const isExact = (fact: Fact): boolean => EXACT.has(fact.kind);
export const spelled = (fact: Fact): boolean => !/\d/.test(fact.raw);

const FULL_DATE = /^date:(\d{4})-(\d\d)-(\d\d)$/;
function sameDate(a: string, b: string): boolean {
  const either = /^date:\?(\d+)\/(\d+)\/(\d+)$/.exec(a) ?? /^date:\?(\d+)\/(\d+)\/(\d+)$/.exec(b);
  if (either) {
    const other = a.startsWith("date:?") ? b : a;
    const [x, y] = [either[1].padStart(2, "0"), either[2].padStart(2, "0")];
    return [`${either[3]}-${x}-${y}`, `${either[3]}-${y}-${x}`, `--${x}-${y}`, `--${y}-${x}`].some((d) => other === `date:${d}`);
  }
  const weekday = /^date:day(\d)$/.exec(a);
  const full = FULL_DATE.exec(b);
  if (weekday && full) return (new Date(Date.UTC(+full[1], +full[2] - 1, +full[3])).getUTCDay() || 7) === Number(weekday[1]);
  const [, yearA, dayA] = /^date:(\d{4}|-)-(.+)$/.exec(a) ?? [];
  const [, yearB, dayB] = /^date:(\d{4}|-)-(.+)$/.exec(b) ?? [];
  return Boolean(dayA) && (yearA === yearB || yearA === "-" || yearB === "-") && (dayA === dayB || dayB?.startsWith(`${dayA}-`) === true);
}

const dollars = (c?: string): boolean => c === "$" || c === "CAD" || c === "USD";

/** The draft's fact says no more than the source's one. */
export function agrees(draft: Fact, source: Pick<Fact, "key" | "kind" | "value">): boolean {
  if (draft.key === source.key) return true;
  if (draft.kind === "date" && source.kind === "date") return sameDate(draft.key, source.key);
  const [a, b] = [draft.value, source.value];
  if (!a || !b || a.n !== b.n) return false;
  if (draft.kind === "money" && source.kind === "money") return dollars(a.currency) && dollars(b.currency) && (a.currency === "$" || b.currency === "$");
  const bare = draft.kind === "number" || source.kind === "number";
  return bare && draft.kind !== "percent" && source.kind !== "percent" && (draft.kind !== "money" || source.kind !== "money");
}

export interface Placed { fact: Fact; span: Span }

/** The exact facts of a text, each with its place. */
export function placed(reader: Reader, text: string, lang: Lang): Placed[] {
  let from = 0;
  const all: Placed[] = [];
  for (const fact of reader.facts(text, lang, "source").filter(isExact)) {
    let start = text.indexOf(fact.raw, from);
    while (start >= 0 && /\d/.test(fact.raw[0]) && /\d/.test(text[start - 1] ?? "")) start = text.indexOf(fact.raw, start + 1);
    if (start < 0) continue;
    from = start + fact.raw.length;
    all.push({ fact, span: { start, end: from } });
  }
  return all;
}

const ledgers = new WeakMap<Brief["sources"], Fact[]>();
/** The ledger, completed with the figures of every source: a cut ledger must not make a true figure false. */
export function ledger(reader: Reader, brief: Brief): Fact[] {
  let own = ledgers.get(brief.sources);
  if (!own) {
    own = brief.sources.flatMap((s) => reader.facts(s.text, reader.detect(s.text), s.n ? "source" : "request")).filter(isExact);
    ledgers.set(brief.sources, own);
  }
  return [...brief.facts.filter(isExact), ...own];
}
