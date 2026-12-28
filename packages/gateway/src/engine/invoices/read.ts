import type { Citation, DocContent, LocaleCode } from "@cocoon/shared";
import { dayIn } from "../form/dates.js";
import { linesOf } from "../form/facts.js";
import { clip, fold } from "../language.js";
import { amountsIn, kindOf, type Tax } from "./amounts.js";
import { isTitle, paperOf, type Paper } from "./paper.js";
import { namedIn, sumsOf, type Line, type Named, type Sums } from "./sums.js";

/** Something read, and where. */
export interface Read<T> {
  value: T;
  from: Citation;
}

export interface Invoice {
  paper: Paper;
  date?: Read<string>;
  /** A day that can be read in two ways, or two days of which nothing says which one it is. */
  dates: string[];
  seller?: Read<string>;
  /** The seller is only the first line of the page. */
  guessed: boolean;
  number?: Read<string>;
  before?: Read<number>;
  taxes: Partial<Record<Tax, Read<number>>>;
  total?: Read<number>;
  /** « CAD », « USD », « EUR », « GBP »; « $ » when nothing says whose dollars; empty when nothing is said. */
  currency: string;
  unsure: Sums["unsure"];
  more?: number;
  /** Its words come from a photo or a scan: a figure can be misread. */
  photo: boolean;
}

type Source = { sourcePath: string; fileName: string };
/** What stands beside or under a label. */
interface Pair {
  label: string;
  value: string;
  line: Line;
}

const MOST_LINES = 4000;
const MOST_DAYS = 300;
/** Beyond this, a line is prose, and none of it is read as a label. */
const MOST_CHARS = 400;
const LETTER = /\p{L}/u;
const plain = (text: string): string => fold(text).replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();

function toLines(content: DocContent, locale: LocaleCode): Line[] {
  return linesOf(content, locale).slice(0, MOST_LINES).flatMap(({ cells, text, place }): Line[] => {
    const parts = (cells ?? text.slice(0, MOST_CHARS).split(/\t+| {3,}/)).map((cell) => cell.replace(/\s+/g, " ").trim().slice(0, MOST_CHARS)).filter(Boolean);
    return parts.length ? [{ cells: parts, text: parts.join(" | "), place }] : [];
  });
}

/** « Date: 3 May », « Date | 3 May », and « Date » over « 3 May ». */
function pairsOf(lines: readonly Line[]): Pair[] {
  return lines.flatMap((line, i) => line.cells.flatMap((cell, c): Pair[] => {
    const own = /^([^:]{1,60}?) ?: ?(\S.*)$/.exec(cell);
    if (own) return [{ label: own[1]!, value: own[2]!, line }];
    const label = cell.replace(/ ?:$/, "");
    if (label.length > 60) return [];
    const beside = line.cells[c + 1];
    const below = lines[i + 1];
    return [
      ...(beside ? [{ label, value: beside, line }] : []),
      ...(below && (below.cells.length === line.cells.length || (c === 0 && cell.endsWith(":")) || line.cells.length === 1) ? [{ label, value: below.cells[c]!, line: below }] : []),
    ];
  }));
}

const DAY = /\d{4}[-/.]\d{1,2}[-/.]\d{1,2}(?!\d)|(?<!\d)\d{1,2}[-/.]\d{1,2}[-/.]\d{4}(?!\d)|(?<!\d)\d{1,2}(?:er|st|nd|rd|th)? \p{L}{3,9}\.?,? \d{4}(?!\d)|(?<!\p{L})\p{L}{3,9}\.? \d{1,2}(?:st|nd|rd|th)? ?,? \d{4}(?!\d)/gu;
const NOT_ITS_DAY = /\b(?:due|echeance|payable|limite|pay\w*|paiement|deliver\w*|livr\w*|ship\w*|expedi\w*|order\w*|commande\w*|period\w*|periode|until|jusqu\w*|since|depuis|check[- ]?(?:in|out)|start|end|debut|fin|print\w*|imprime\w*|expir\w*|birth|naissance)\b/;
const ITS_DAY = /\b(?:(?:invoice|bill(?:ing)?|receipt|issued?|transaction|sale) ?(?:date|on)|date (?:of (?:invoice|issue|sale)|de (?:la )?(?:factur\w*|vente|transaction)|d'emission|facture|issued)|date (?:invoice|issued)|facture (?:n.{1,30} )?du|facture le|emise? le|dated?)\b|^date\b/;

/** The two readings of « 03/05/2026 »: the page itself may say which one it writes, with another of its days. */
function dayFirst(days: readonly string[]): boolean | null {
  const said = new Set(days.flatMap((day) => {
    const [, a, b] = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}$/.exec(day) ?? [];
    return !a || a === b || (Number(a) > 12) === (Number(b) > 12) ? [] : [Number(a) > 12];
  }));
  return said.size === 1 ? [...said][0]! : null;
}

function dateOf(lines: readonly Line[], pairs: readonly Pair[]): Pick<Invoice, "dates"> & { date?: { value: string; line: Line } } {
  const seen = lines.flatMap((line) => line.cells.flatMap((cell) => [...cell.matchAll(DAY)].map((found) => ({ day: found[0], before: plain(cell.slice(0, found.index)), line })))).slice(0, MOST_DAYS);
  const first = dayFirst(seen.map(({ day }) => day));
  const iso = (day: string): string | null => {
    const at = dayIn(day.replace(/ ,/, ","));
    const [, a, b, year] = (!at && first !== null && /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(day)) || [];
    const known = at ?? (a && dayIn(`${year}-${first ? b : a}-${first ? a : b}`));
    return known ? known.map((part) => String(part).padStart(2, "0")).join("-") : null;
  };
  const labels = (one: (typeof seen)[number]): string[] => [one.before, ...pairs.filter(({ value, line }) => line === one.line && value.startsWith(one.day)).map(({ label }) => plain(label))].filter((text) => LETTER.test(text));
  // « 31 Juillet 2015 » is also a word and a number: only real days count.
  const days = seen.flatMap((one) => {
    const value = iso(one.day);
    if (!value && !/^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}$/.test(one.day)) return [];
    const about = labels(one);
    const weight = about.some((text) => ITS_DAY.test(text) && !NOT_ITS_DAY.test(text)) ? 2 : about.some((text) => NOT_ITS_DAY.test(text)) ? 0 : 1;
    return [{ ...one, value, weight }];
  });
  const most = Math.max(0, ...days.map(({ weight }) => weight));
  const best = most ? days.filter(({ weight }) => weight === most) : [];
  const different = [...new Set(best.map(({ value, day }) => value ?? day))];
  const [one] = best;
  return different.length === 1 && one?.value ? { date: { value: one.value, line: one.line }, dates: [] } : { dates: different };
}

const NUMBER = /^(?:tax )?(?:invoice|facture|bill|receipt|recu|credit note|note de credit)(?: (?:de )?(?:no|nr|num|number|numero|id))?\b|^(?:no|n|number|numero)\b[.°o ]*(?:of |de )?(?:the |la |l')?(?:invoice|facture|receipt|recu)\b/;
/** What else such a label may say. « Invoice date », « Invoice total » are no number. */
const NO_MORE = /^[\W\d]*$/;
const MARKED = /^(?:invoice|facture|bill|receipt|re[cç]u)\s*(?:(?:no|nr|num|number|num[eé]ro|id)\b\.?|n ?[°ºo]|#)?\s*[:#]*\s*(?=\S*\d)([\p{L}\d][\p{L}\d/_.-]{0,39})/iu;
const TOKEN = /^[#: ]*(?=\S*\d)([\p{L}\d][\p{L}\d/_.-]{0,39})(?![\p{L}\d])/u;

const CREDITED = /^(?:credit (?:note|memo)|note de cr[ée]dit|facture de cr[ée]dit|avoir|cr[ée]dit(?= ?(?:n|#)))\s*(?:(?:no|nr|num|number|num[eé]ro|id)\b\.?|n ?[°ºo]|#)?\s*[:#]*\s*(?=\S*\d)([\p{L}\d][\p{L}\d/_.-]{0,39})/iu;

function numberOf(lines: readonly Line[], pairs: readonly Pair[]): { value: string; line: Line } | undefined {
  const fits = (value: string): boolean => !dayIn(value) && !/^\d{4}-\d\d-\d\d$/.test(value) && !/^\d+[.,]\d{2}$/.test(value);
  const marked = pairs.flatMap(({ label, value, line }) => (NUMBER.test(plain(label)) && NO_MORE.test(plain(label).replace(NUMBER, "")) ? [{ value: TOKEN.exec(value)?.[1] ?? "", line }] : []));
  const inOne = (form: RegExp) => lines.flatMap((line) => line.cells.map((cell) => ({ value: form.exec(cell)?.[1] ?? "", line })));
  // A credit note also names the invoice it gives back.
  return [...(paperOf(lines) === "credit" ? inOne(CREDITED) : []), ...inOne(MARKED), ...marked].map((one) => ({ ...one, value: one.value.replace(/[.,]+$/, "") })).find(({ value }) => value && fits(value));
}

const SELLER = /^(?:sold by|seller|vendor|supplier|bill(?:ed)? from|issued by|service provider|remit to|(?:make )?cheques? payable to|payable to|vendeur|vendu par|fournisseur|emetteur|emise? par|(?:cheque )?a l'ordre de|from|de)$/;
const BUYER = /^(?:(?:bill(?:ed|ing)?|sold|ship(?:ped|ping)?|invoiced?|deliver(?:ed|y)?) ?(?:to|address)|(?:to|a)(?= ?:|$)|customer|client|buyer|guest name|facture a|vendu a|livre a|expedie a|adresse de (?:facturation|livraison)|acheteur)(?: address)?(?![a-z])/;
const TITLE = /^(?:(?:tax |sales |retail |commercial |original |payment )*(?:invoices?|receipts?|bill|statement|facture|recu|releve|original|copie?|page)(?: (?:de|of) \w+)?[ \d/#.-]*)+$/;
const LEGAL = /(?<![\p{L}])(?:inc|lt[ée]e?|ltd|llc|llp|corp(?:oration)?|limited|limit[ée]e|enr|s\.?e\.?n\.?c(?:\.?r\.?l)?|gmbh|ag|sarl|s\.?a\.?s|plc|co-?op[ée]?rative|pty)\.?(?![\p{L}])/iu;
const MAIL_OF_ALL = /^(?:gmail|hotmail|outlook|yahoo|icloud|live|msn|videotron|sympatico|bell|rogers|telus|shaw|proton|protonmail|example)$/;
const letters = (text: string): string => fold(text).replace(/[^a-z0-9]/g, "");

/** Words that can be the name of a business: not an address, a day, an amount nor a title. */
function nameIn(cell: string): string | null {
  if (TITLE.test(plain(cell).slice(0, 70)) || MARKED.test(cell) || isTitle(cell)) return null;
  const text = cell.replace(/[\s,;]*(?:invoice|receipt|facture|re[cç]u)$/i, "").replace(/[\s,;|]+$/, "").trim();
  if (text.length < 2 || text.length > 70 || !/^[\p{Lu}\d]/u.test(text) || (text.match(/\p{L}/gu)?.length ?? 0) < 2) return null;
  if (/[:@<>]|https?|www\.|\d{3}[ -]\d{4}/.test(text) || /^\d+[ ,]/.test(text) || /[A-Z]\d[A-Z] ?\d[A-Z]\d/.test(text)) return null;
  return SELLER.test(plain(text)) || BUYER.test(plain(text)) || kindOf(text) || amountsIn(text).length || text.match(DAY) ? null : text;
}

function sellerOf(lines: readonly Line[], pairs: readonly Pair[]): { value: string; line: Line; guessed: boolean } | undefined {
  for (const { label, value, line } of pairs) {
    const name = SELLER.test(plain(label)) && nameIn(value);
    if (name) return { value: name, line, guessed: false };
  }
  const names = lines.flatMap((line, i) => line.cells.flatMap((cell) => { const name = nameIn(cell); return name ? [{ value: name, line, i }] : []; }));
  // « info@plomberieroy.ca » says that « Plomberie Roy inc. » is who writes.
  const homes = [...new Set(lines.slice(0, 400).flatMap(({ text }) => [...text.matchAll(/(?:@|https?:\/\/(?:www\.)?|www\.)([\w-]{3,40})\.[a-z]{2,}/gi)].map((found) => letters(found[1]!))))].filter((home) => home.length > 3 && !MAIL_OF_ALL.test(home));
  /** « plomberieroy » for « Plomberie Roy inc. », of plomberieroy.ca and of plomberieroy-mtl.ca. */
  const isHome = (name: string): boolean => homes.some((one) => letters(name).startsWith(one) || (letters(name.replace(LEGAL, "")).length > 5 && one.startsWith(letters(name.replace(LEGAL, "")))));
  const until = lines.findIndex(({ cells }) => cells.some((cell) => BUYER.test(plain(cell))));
  const theirs = (at: number): boolean => until >= 0 && at > until && at < until + 6;
  const home = names.filter(({ value, i }) => !theirs(i) && isHome(value)).sort((a, b) => a.value.length - b.value.length)[0];
  if (home) return { ...home, guessed: false };
  const top = names.filter(({ i }) => i < (until < 0 ? 10 : Math.min(until, 10)));
  const firm = top.find(({ value }) => LEGAL.test(value));
  const first = firm ?? top[0];
  // Above « Bill to », a firm is who writes. Without these words, it may be who pays.
  return first && { ...first, guessed: !firm || until < 0 };
}

function currencyOf(lines: readonly Line[], signs: readonly string[], taxes: Sums["taxes"]): string {
  const [sign = ""] = signs.filter((one) => one && one !== "$");
  if (sign) return sign;
  const text = lines.map((line) => line.text).join("\n");
  const [code, other] = [...new Set([...text.matchAll(/(?<![\p{L}\d])(CAD|USD|EUR|GBP)(?![\p{L}\d])/gu)].map((found) => found[1]!))];
  if (code && !other) return code;
  if (/€/.test(text)) return "EUR";
  if (taxes.GST || taxes.QST || /canadian (?:currency|dollars|funds)|dollars? canadiens?|(?<![\p{L}\d])[A-Z]\d[A-Z] ?\d[A-Z]\d(?![\p{L}\d])|\d{9} ?RT ?\d{4}|\d{10} ?TQ ?\d{4}/iu.test(text)) return "CAD";
  if (/\$/.test(text)) return /(?<![\p{L}])[A-Z]{2},? \d{5}(?:-\d{4})?(?!\d)/u.test(text) ? "USD" : "$";
  return "";
}

function readOne(lines: readonly Line[], base: Source, photos: ReadonlySet<string>): Invoice {
  const pairs = pairsOf(lines);
  const read = <T,>(value: T, line: Line): Read<T> => ({ value, from: { ...base, location: line.place, excerpt: clip(line.text, 280) } });
  const paper = paperOf(lines);
  const { before, taxes, total, unsure, more } = sumsOf(namedIn(lines));
  // What a credit note gives back is taken off. Some already print it so.
  const sign = paper === "credit" && (total ?? before ?? { value: 0 }).value > 0 ? -1 : 1;
  const amount = ({ value, line }: Named): Read<number> => read(sign * value, line);
  const { date, dates } = dateOf(lines, pairs);
  const seller = sellerOf(lines, pairs);
  const number = numberOf(lines, pairs);
  const signs = [total, before, ...Object.values(taxes)].map((one) => one?.sign ?? "");
  return {
    paper,
    ...(date ? { date: read(date.value, date.line) } : {}),
    dates,
    ...(seller ? { seller: read(seller.value, seller.line) } : {}),
    guessed: seller?.guessed ?? false,
    ...(number ? { number: read(number.value, number.line) } : {}),
    ...(before ? { before: amount(before) } : {}),
    taxes: Object.fromEntries(Object.entries(taxes).map(([kind, one]) => [kind, amount(one)])),
    ...(total ? { total: amount(total) } : {}),
    currency: currencyOf(lines, signs, taxes),
    unsure,
    ...(more === undefined ? {} : { more }),
    photo: [total, before].some((one) => one && photos.has(one.line.place)),
  };
}

/** One PDF may hold several invoices: each has its own number, and its own total. */
export function invoicesIn(content: DocContent, base: Source, locale: LocaleCode): Invoice[] {
  const lines = toLines(content, locale);
  const photos = new Set(content.kind === "source" ? content.pages.flatMap(({ ocr, number }) => (ocr ? [`page ${number}`] : [])) : []);
  const groups: Array<{ number: string; lines: Line[] }> = [];
  for (const place of new Set(lines.map((line) => line.place))) {
    if (content.kind !== "source") break;
    const page = lines.filter((line) => line.place === place);
    const number = numberOf(page, pairsOf(page))?.value ?? "";
    const last = groups.at(-1);
    if (last && (!number || number === last.number)) last.lines.push(...page);
    else groups.push({ number, lines: page });
  }
  const several = groups.map((group) => readOne(group.lines, base, photos));
  return several.length > 1 && several.every((one) => one.number && one.total) ? several : [readOne(lines, base, photos)];
}
