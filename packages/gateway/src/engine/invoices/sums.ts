import { amountsIn, asCut, kindOf, TAX_KINDS, type Kind, type Printed, type Tax } from "./amounts.js";

export interface Line {
  cells: readonly string[];
  text: string;
  place: string;
}

/** An amount that the page names: « GST 5.00 », and the line that says it. */
export interface Named extends Printed {
  kind: Kind;
  line: Line;
}

const LETTERS = /\p{L}/u;
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.025;
const sum = (values: readonly number[]): number => values.reduce((all, one) => all + one, 0);
const isTax = (kind: Kind | null): kind is Tax => (TAX_KINDS as readonly (Kind | null)[]).includes(kind);
const isTotal = (kind: Kind | null): boolean => kind === "grand" || kind === "total" || kind === "due";

/** « Subtotal | 100.00 », « TPS 5 % : 5,00 $ TVQ 9,975 % : 9,98 $ »: of what follows a label, the last amount is its own. */
function onTheLine(line: Line): Named[] {
  const out: Named[] = [];
  let kind: Kind | null = null;
  let held: Printed | null = null;
  const end = (): void => {
    if (kind && held) out.push({ ...held, kind, line });
    [kind, held] = [null, null];
  };
  const hear = (words: string): void => {
    if (!LETTERS.test(words)) return;
    const said = kindOf(words);
    if (said || held) end();
    kind = said ?? kind;
  };
  for (const cell of line.cells) {
    let from = 0;
    for (const amount of amountsIn(cell)) {
      hear(cell.slice(from, amount.at));
      held = amount;
      from = amount.end;
    }
    hear(cell.slice(from));
  }
  end();
  return out;
}

/** What the headings of a row say, in their order. Two of them may stand in one cell. */
function kindsAlong(cells: readonly string[]): Kind[] {
  return cells.flatMap((cell) => {
    const words = cell.split(/\s+/).slice(0, 12);
    const out: Kind[] = [];
    for (let i = 0; i < words.length; i += 1) {
      const alone = kindOf(words[i]!);
      const more = [3, 2].find((n) => i + n <= words.length && ![null, alone].includes(kindOf(words.slice(i, i + n).join(" "))));
      const kind = more ? kindOf(words.slice(i, i + more).join(" ")) : alone;
      if (kind) out.push(kind);
      if (more) i += more - 1;
    }
    return out;
  });
}

/** Which of these amounts, in their order, are the kinds: only when the first and the taxes make the total. */
function provenBy(kinds: readonly Kind[], amounts: readonly Printed[]): Printed[] | null {
  const pick = (from: number, chosen: Printed[]): Printed[] | null => {
    if (chosen.length === kinds.length) {
      const values = chosen.map((one) => one.value);
      return !values.includes(0) && near(sum(values.slice(0, -1)), values.at(-1)!) ? chosen : null;
    }
    for (let i = from; i < amounts.length; i += 1) {
      const found = pick(i + 1, [...chosen, amounts[i]!]);
      if (found) return found;
    }
    return null;
  };
  const whole = kinds.length > 2 && kinds.length <= 5 && kinds[0] === "before" && isTotal(kinds.at(-1)!) && kinds.slice(1, -1).every(isTax);
  return whole && amounts.length <= 12 ? pick(0, []) : null;
}

const onlyAmounts = (line: Line): boolean => amountsIn(line.text).length > 0 && !LETTERS.test(amountsIn(line.text).reduceRight((text, { at, end }) => text.slice(0, at) + text.slice(end), line.text));

/** The names stand above their amounts, in a row or in a column. */
function underTheirNames(lines: readonly Line[]): Named[] {
  return lines.flatMap((first, i): Named[] => {
    if (!onlyAmounts(first) || (i > 0 && onlyAmounts(lines[i - 1]!))) return [];
    let end = i;
    while (lines[end] && onlyAmounts(lines[end]!)) end += 1;
    const amounts = lines.slice(i, end).flatMap((line) => amountsIn(line.text).map((one) => ({ ...one, line })));
    let names: string[] = [];
    for (let j = i - 1; j >= Math.max(0, i - 8) && !amountsIn(lines[j]!.text).length; j -= 1) {
      names = [...lines[j]!.cells.filter((cell) => LETTERS.test(cell)), ...names];
      if (names.length !== amounts.length || !kindOf(names[0]!)) continue;
      return names.flatMap((name, n): Named[] => {
        const kind = kindOf(name);
        return kind ? [{ ...amounts[n]!, kind }] : [];
      });
    }
    const row = amountsIn(first.text);
    for (const above of lines.slice(Math.max(0, i - 3), i)) {
      const kinds = kindsAlong(above.cells);
      const last = kinds.findIndex(isTotal);
      const known = kinds.slice(0, last + 1);
      const proven = provenBy(known, row) ?? provenBy(known, asCut(row));
      if (proven) return proven.map((one, n) => ({ ...one, kind: known[n]!, line: first }));
    }
    return [];
  });
}

/** « Total | 100.00 | 5.00 | 9.98 | 114.98 », under the names of its columns. */
function alongTheTotal(lines: readonly Line[]): Named[] {
  /** The taxes that the last headings name, by how many they are. */
  const heads = new Map<number, Tax[]>();
  return lines.flatMap((line): Named[] => {
    let row = amountsIn(line.text);
    if (!row.length) {
      const named = kindsAlong(line.cells).filter(isTax);
      if (named.length) heads.set(named.length, named);
    }
    if (row.length < 3 || !isTotal(kindOf(line.text.slice(0, row[0]!.at)))) return [];
    const addsUp = (all: readonly Printed[]): boolean => near(sum(all.slice(0, -1).map((one) => one.value)), all.at(-1)!.value) && all.at(-1)!.value !== 0;
    if (!addsUp(row)) row = asCut(row);
    if (!addsUp(row)) return [];
    const taxes = heads.get(row.length - 2) ?? (row.length === 3 ? ["TAX" as const] : null);
    return taxes ? row.map((one, n) => ({ ...one, line, kind: n === 0 ? "before" : (taxes[n - 1] ?? "total") })) : [];
  });
}

export const namedIn = (lines: readonly Line[]): Named[] => [...lines.flatMap(onTheLine), ...underTheirNames(lines), ...alongTheTotal(lines)];

export interface Sums {
  before?: Named;
  taxes: Partial<Record<Tax, Named>>;
  total?: Named;
  /** A larger total that the page also names: with a tip, or with what was owed before. */
  more?: number;
  /** Two amounts or more have this name, and nothing says which one it is. */
  unsure: Array<{ kind: "before" | "total" | Tax; values: number[] }>;
}

const distinct = (all: readonly Named[]): Named[] => all.filter((one, i) => all.findIndex((other) => near(other.value, one.value)) === i).slice(0, 8);
const RANK: Partial<Record<Kind, number>> = { grand: 2, total: 1, due: 0 };

const ofKind = (named: readonly Named[], kind: Kind): Named[] => distinct(named.filter((one) => one.kind === kind));
const totalsIn = (named: readonly Named[]): Named[] => named.filter(({ kind }) => isTotal(kind)).sort((a, b) => RANK[b.kind]! - RANK[a.kind]! || b.value - a.value);

/** The amounts that agree with each other. */
function agreeing(named: readonly Named[]): (Sums & { before: Named; total: Named }) | null {
  const totals = totalsIn(named);
  const befores = ofKind(named, "before");
  // Two rates of one tax: each has its line, and their sum may have none.
  const choices = TAX_KINDS.flatMap((kind): Array<{ kind: Tax; from: Named[] }> => {
    const found = ofKind(named, kind);
    const all = found.length > 1 ? [{ ...found[0]!, value: Math.round(sum(found.map((one) => one.value)) * 100) / 100 }] : [];
    return found.length ? [{ kind, from: [...found, ...all] }] : [];
  });
  const parts = choices.filter(({ kind }) => kind !== "TAX");
  const sets = (left: typeof choices): Array<Partial<Record<Tax, Named>>> =>
    left.reduce<Array<Partial<Record<Tax, Named>>>>((all, { kind, from }) => all.flatMap((one) => from.map((tax) => ({ ...one, [kind]: tax }))).slice(0, 500), [{}]);
  // « Taxes 14.98 » beside the GST and the QST is their sum: it counts once.
  const taxes = [...(parts.length ? sets(parts) : []), ...sets(choices)];
  for (const total of totals) {
    for (const before of befores) {
      const set = taxes.find((one) => near(before.value + sum(Object.values(one).map((tax) => tax.value)), total.value));
      const more = totals.find((one) => one.value > total.value && !near(one.value, total.value))?.value;
      if (set) return { before, taxes: set, total, unsure: [], ...(more === undefined ? {} : { more }) };
    }
  }
  return null;
}

/** Sales taxes take between 4 % and 30 % of what they are on. */
const usual = ({ before, taxes }: Sums & { before: Named }): boolean => {
  const rate = sum(Object.values(taxes).map((tax) => tax.value)) / before.value;
  return rate > 0.04 && rate < 0.3;
};

/** The amounts that agree, among all that the pages name; else each one that has only one value. */
export function sumsOf(named: readonly Named[]): Sums {
  const whole = agreeing(named);
  const cut = named.some((one) => one.cut !== undefined) ? agreeing(asCut(named)) : null;
  // Without their thousands, the parts still make the total: a sum that agrees both ways proves neither.
  if (!whole && cut) return cut;
  // « Subtotal 2 100.00, GST 5.00 » is 2 things at 100.00, or 2,100.00 of which 100.00 is taxed.
  const odd = Boolean(whole && cut && !usual(whole) && usual(cut));
  if (whole && !odd && !(cut && [whole.before, whole.total, ...Object.values(whole.taxes)].some((one) => one.loose))) return whole;
  const unsure: Sums["unsure"] = [];
  const only = (kind: Sums["unsure"][number]["kind"], found: readonly Named[]): Named | undefined => {
    const [one] = found;
    const two = (amount: Named): boolean => amount.cut !== undefined && Boolean(odd || amount.loose);
    if (found.length === 1 && !two(one!)) return one;
    if (one) unsure.push({ kind, values: found.flatMap((amount) => (two(amount) ? [amount.value, amount.cut!] : [amount.value])) });
    return undefined;
  };
  const totals = whole ? [whole.total] : totalsIn(named);
  const before = only("before", whole ? [whole.before] : ofKind(named, "before"));
  const total = only("total", distinct(totals.filter((one) => RANK[one.kind] === RANK[totals[0]!.kind])));
  const alone = Object.fromEntries(TAX_KINDS.flatMap((kind) => { const tax = only(kind, whole ? Object.values(whole.taxes).filter((one) => one.kind === kind) : ofKind(named, kind)); return tax ? [[kind, tax]] : []; }));
  return { ...(before ? { before } : {}), taxes: alone, ...(total ? { total } : {}), unsure };
}
