import { fold } from "../language.js";

/** An amount as it is printed: « $1,234.56 », « 1 234,56 $ », « -5.00 ». */
export interface Amount {
  value: number;
  /** What stands beside it: « $ », « CAD », « USD », « EUR », « GBP »; empty when nothing does. */
  sign: string;
}

const SIGN = String.raw`(?:(?:CA|US|C|CAD|USD) ?)?\$(?: ?(?:CAD|USD|CA|US)(?!\p{L}))?|€|£|(?:CAD|USD|EUR|GBP)(?!\p{L})`;
const MONEY = new RegExp(
  String.raw`(?<![\p{L}\d.,/_$-])(?<minus>[-−(])?(?:(?<before>${SIGN}) ?)?(?<inner>[-−])?(?<whole>\d{1,3}(?:(?<gap>[ .,'])\d{3})(?:\k<gap>\d{3}){0,3}|\d{1,12})(?<cents>[.,]\d{2})?(?!\d|[.,/-]\d| ?%)(?: ?(?<after>${SIGN}))?`,
  "gu",
);

function signOf(text: string): string {
  if (/US/.test(text)) return "USD";
  if (/C/.test(text)) return "CAD";
  return text.includes("€") || text === "EUR" ? "EUR" : text.includes("£") || text === "GBP" ? "GBP" : text ? "$" : "";
}

export interface Printed extends Amount {
  at: number;
  end: number;
  /** « 1 278.61 » is also one thing at 278.61: that second reading. */
  cut?: number;
  /** Numbers stand right beside it, so that nothing says which reading is right. */
  loose?: boolean;
}

/** The second reading of each amount that has one. */
export const asCut = <T extends Printed>(all: readonly T[]): T[] => all.map(({ cut, loose, ...one }) => (cut === undefined ? { ...one, cut, loose } : { ...one, value: cut }) as T);

/** The amounts of a line, in their order. A number with neither a sign nor cents is no amount: it may be a quantity. */
export function amountsIn(line: string): Printed[] {
  const text = line.replace(/[\u00a0\u202f\u2009]/g, " ");
  const all = [...text.matchAll(MONEY)].flatMap((found): Printed[] => {
    const { minus = "", before = "", inner = "", whole = "", gap = "", cents = "", after = "" } = found.groups!;
    if (!before && !after && !cents) return [];
    const end = found.index + found[0].length;
    const less = minus === "(" ? text[end] === ")" : Boolean(minus || inner);
    const valueOf = (digits: string): number => Number(`${less ? "-" : ""}${digits.replace(/\D/g, "")}.${cents.slice(1) || "0"}`);
    // « 1 278,61 » and « 1 278.61 $ » have one reading, and nobody writes 0 dollars « 000.00 ».
    const rest = gap === " " && cents.startsWith(".") && !before && !after ? whole.slice(whole.indexOf(" ") + 1) : "";
    return [{ value: valueOf(whole), sign: signOf(before || after), at: found.index, end, ...(/^[1-9]/.test(rest) ? { cut: valueOf(rest) } : {}) }];
  });
  /** Between the two, nothing: no word, no other cell. */
  const touch = (from: number, to: number): boolean => !/[\p{L}|]/u.test(text.slice(from, to));
  return all.map((one, i): Printed => {
    const next = all[i + 1];
    const loose = one.cut !== undefined && (/\d $/.test(text.slice(0, one.at)) || Boolean(next && touch(one.end, next.at)));
    return loose ? { ...one, loose } : one;
  });
}

/** The one amount that words hold, « environ 1 000 € ». `whole`: they hold nothing else. */
export function amountIn(text: string, whole = false): number | null {
  const [one, more] = amountsIn(text);
  return !one || more || (whole && (one.at > 0 || one.end < text.length)) ? null : one.value;
}

/** What an amount is, by the words before it. « GST » is also the HST: one return, one column. */
export const TAX_KINDS = ["GST", "QST", "PST", "VAT", "TAX"] as const;
export type Tax = (typeof TAX_KINDS)[number];
export type Kind = "before" | Tax | "grand" | "total" | "due";

const FEDERAL = "(?:gst|tps|hst|tvh)";
const OWN = "(?:qst|tvq|pst|tvp|rst)";
const TAXES: ReadonlyArray<[Tax, string]> = [
  // « TPS/TVQ : 14,98 $ » is the two of them in one.
  ["TAX", `${FEDERAL} ?(?:/|\\+|&|and|et) ?${OWN}|(?:sales |estimated )?tax(?:es)?(?: de vente)?`],
  ["GST", `${FEDERAL}(?: ?/ ?${FEDERAL})?`],
  ["QST", "qst|tvq"],
  ["PST", "pst|tvp|rst"],
  ["VAT", "vat|tva"],
];
const LEAD = String.raw`(?:(?:your|the|total|amount|montant|votre|le|la|les|dont|including|plus|bc|on|qc|mb|sk|ns|nb|nl|pe) (?:of |de (?:la |l')?|des |d')?)*`;
const TAX = TAXES.map(([kind, names]): [Tax, RegExp] => [kind, new RegExp(`^${LEAD}(?:${names})(?![a-z])(?!:? ?(?:rate|no\\b|number|numero|id\\b|reg|exempt|invoice|n°|#))`)]);
const TOTALS: ReadonlyArray<[Kind, RegExp]> = [
  ["before", /^(?:(?:your|votre|le|the) )?(?:sub ?-? ?total|sous ?-? ?total|net (?:amount|total)|total (?:net\b(?! (?:a payer|due))|ht\b|hors taxe|hors tva|before tax|avant (?:les )?taxe|excl)|montant (?:[a-z]{3} )?(?:ht\b|hors taxe|net\b(?! a payer)|avant (?:les )?taxe)|(?:amount )?before tax|avant (?:les )?taxe)/],
  ["due", /^(?:(?:your|votre|le|the) )?(?:(?:total |new |nouveau )?(?:amount|balance|solde|montant|total)(?: total)? (?:now )?(?:due|du|owing|payable|a payer)|net a payer|(?:somme )?a payer|(?:please )?pay this amount|new balance|nouveau solde)(?![a-z])/],
  ["grand", /^(?:(?:your|votre|le|the) )?(?:grand total|total general|total (?:ttc|gross|incl|amount|for this invoice|(?:de la )?facture|invoice|with tax|avec (?:les )?taxe|tax(?:es)? incl|toutes taxes|after tax|apres (?:les )?taxe)|(?:invoice|montant|amount) total|montant (?:[a-z]{3} )?ttc)(?![a-z])/],
];
/** « Total des heures », « total savings » are no total of an invoice. */
const BARE = /^(?:(?:your|votre|le|the) )?total(?: (?:in|en))?[^a-z]*(?:(?:cad|usd|eur|ca|us)[^a-z]*)?$/;

/** What these words announce; null when they are about something else. */
export function kindOf(words: string): Kind | null {
  const text = fold(words).replace(/[’‘]/g, "'").replace(/^[^a-z]+/, "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const tax = TAX.find(([, form]) => form.test(text));
  if (tax && !/^(?:total |montant )?tax(?:es)? (?:incl|excl)/.test(text)) return tax[0];
  return TOTALS.find(([, form]) => form.test(text))?.[0] ?? (BARE.test(text) ? "total" : null);
}
