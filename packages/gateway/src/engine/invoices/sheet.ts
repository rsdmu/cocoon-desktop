import { cellText, newId, recalculate, toA1, type Cell, type Citation, type LocaleCode, type Sheet } from "@cocoon/shared";
import { fold } from "../language.js";
import { TAX_KINDS } from "./amounts.js";
import type { Invoice, Read } from "./read.js";
import { INVOICES } from "./words.js";

/** One line of the sheet: an invoice and its file, or a file that gave none and why. */
export interface Entry {
  files: string[];
  /** To open the file from its name. */
  from: Citation;
  invoice: Invoice | null;
  notes: string[];
}

const letters = (text = ""): string => fold(text).replace(/[^a-z0-9]/g, "");
/** Under a dollar sign, a euro would lie. */
const moneyFormat = (currency: string): "currency" | "number" => (["CAD", "USD", "$"].includes(currency) ? "currency" : "number");
const taxesOf = (invoice: Invoice): number[] => Object.values(invoice.taxes).map((tax) => tax.value);

export const moneyOf = ({ currency }: Invoice, locale: LocaleCode) => (value: number): string => cellText({ value, format: moneyFormat(currency) }, locale);

/** What a person should look at in the invoice itself, before they trust its line. */
export function doubtsOf(invoice: Invoice, locale: LocaleCode): string[] {
  const say = INVOICES[locale];
  const money = moneyOf(invoice, locale);
  const { before, total, unsure, taxes, more } = invoice;
  const parts = before && [before.value, ...taxesOf(invoice)].reduce((all, one) => all + one, 0);
  const names = { ...say.taxes, before: say.before, total: say.total };
  // Two figures misread in a way that still adds up: too rare to ask for each photo.
  const proven = parts !== undefined && total !== undefined && Math.abs(parts - total.value) < 0.025 && Object.keys(taxes).length > 0;
  const open = new Set(unsure.map(({ kind }) => kind));
  return [
    ...(invoice.paper === "credit" ? [say.credit] : invoice.paper === "account" ? [say.account] : []),
    ...(invoice.photo && !proven ? [say.photo] : []),
    ...(parts !== undefined && total && Math.abs(parts - total.value) >= 0.025 ? [say.noSum(money(parts), money(total.value))] : []),
    ...unsure.map(({ kind, values }) => say.which(names[kind], values.map(money).join(" / "))),
    ...(!total && !open.has("total") ? [say.noTotal] : []),
    ...(!before && !open.has("before") ? (Object.keys(taxes).length ? [say.noBefore] : total ? [say.onlyTotal] : []) : []),
    ...(more === undefined ? [] : [say.more(money(more))]),
    ...(invoice.date ? [] : [invoice.dates.length ? say.whichDate(invoice.dates.slice(0, 3).join(" / ")) : say.noDate]),
    ...(invoice.seller ? (invoice.guessed ? [say.guessed] : []) : [say.noSeller]),
    ...(invoice.currency === "$" ? [say.whoseDollars] : invoice.currency ? [] : [say.noCurrency]),
  ];
}

/** The same seller, number and total, and no two dates: one line for all its files. */
export function onceEach(entries: readonly Entry[], locale: LocaleCode): { lines: Entry[]; twice: string[][]; perhaps: string[][] } {
  const say = INVOICES[locale];
  const lines: Entry[] = [];
  const perhaps: string[][] = [];
  const same = (a: Read<string> | undefined, b: Read<string> | undefined): boolean => Boolean(a && b && letters(a.value) === letters(b.value));
  // « 001 » of 2025 and « 001 » of 2026 are two invoices.
  const otherDay = (a: Read<string> | undefined, b: Read<string> | undefined): boolean => Boolean(a && b && a.value !== b.value);
  for (const entry of entries) {
    const { invoice } = entry;
    const others = lines.filter((line) => invoice?.total && line.invoice?.total?.value === invoice.total.value && line.invoice.currency === invoice.currency);
    const known = others.find((line) => same(line.invoice!.seller, invoice!.seller) && same(line.invoice!.number, invoice!.number) && !otherDay(line.invoice!.date, invoice!.date));
    if (known) {
      known.files.push(...entry.files);
      if (!known.notes.includes(say.twice)) known.notes.unshift(say.twice);
      continue;
    }
    const isTwin = ({ invoice: other }: Entry): boolean => Boolean(other && invoice && other.paper === invoice.paper && same(other.seller, invoice.seller) && same(other.number, invoice.number));
    // Two numbers that differ are two invoices: a rent is the same every month.
    const like = others.find((line) => !(line.invoice!.number && invoice!.number) ? same(line.invoice!.seller, invoice!.seller) && (same(line.invoice!.date, invoice!.date) || !line.invoice!.date || !invoice!.date) : same(line.invoice!.number, invoice!.number))
      // The same number with another total: an invoice, and the one that corrects it.
      ?? lines.find(isTwin);
    if (like) perhaps.push([like.files[0]!, entry.files[0]!]);
    lines.push({ ...entry, files: [...entry.files], notes: [...(like ? [say.perhaps(String(lines.indexOf(like) + 2))] : []), ...entry.notes] });
  }
  return { lines, twice: lines.filter((line) => line.files.length > 1).map((line) => line.files), perhaps };
}

const WIDTHS = { date: 100, seller: 220, number: 130, money: 110, currency: 80, file: 220, check: 420 };

/** One line for each invoice, and one total for each currency. The totals are formulas. */
export function invoiceSheet(lines: readonly Entry[], locale: LocaleCode): Sheet {
  const say = INVOICES[locale];
  const kinds = TAX_KINDS.filter((kind) => lines.some(({ invoice }) => invoice?.taxes[kind]));
  // A column where nothing was found would end in a total of 0, which no invoice says.
  const before = lines.some(({ invoice }) => invoice?.before);
  const sums = (before ? 1 : 0) + kinds.length + 1;
  const [firstSum, currencyAt] = [3, 3 + sums];
  const nameOf = (invoice: Invoice): string => invoice.currency || say.unknown;
  const made = (cell: Cell): Cell => ({ ...cell, author: "cocoon" });
  const text = (one: Read<string> | undefined, format?: "date"): Cell => made(one ? { value: one.value, from: one.from, ...(format ? { format } : {}) } : { value: null });
  const rows = lines.map(({ files, from, invoice, notes }): Cell[] => {
    const format = moneyFormat(invoice?.currency ?? "");
    const money = (one: Read<number> | undefined): Cell => made(one ? { value: one.value, format, from: one.from } : { value: null });
    return [
      text(invoice?.date, "date"), text(invoice?.seller), text(invoice?.number),
      ...(before ? [money(invoice?.before)] : []), ...kinds.map((kind) => money(invoice?.taxes[kind])), money(invoice?.total),
      made({ value: invoice && (invoice.total || invoice.before) ? nameOf(invoice) : null }),
      made({ value: files.join(", "), from }),
      made(notes.length ? { value: notes.join(" "), fill: "yellow" } : { value: null }),
    ];
  });
  const heads = [say.date, say.seller, say.number, ...(before ? [say.before] : []), ...kinds.map((kind) => say.taxes[kind]), say.total, say.currency, say.file, say.check];
  const currencies = [...new Set(lines.flatMap(({ invoice }) => (invoice && (invoice.total || invoice.before) ? [nameOf(invoice)] : [])))];
  const column = (col: number): string => `${toA1(1, col)}:${toA1(lines.length, col)}`;
  const totals = currencies.map((name): Cell[] => [
    made({ value: currencies.length > 1 ? `${say.total} ${name}` : say.total, bold: true }), made({ value: null }), made({ value: null }),
    ...Array.from({ length: sums }, (_, i): Cell => made({
      value: null,
      formula: currencies.length > 1 ? `=SUMIF(${column(currencyAt)},"${name}",${column(firstSum + i)})` : `=SUM(${column(firstSum + i)})`,
      bold: true,
      format: moneyFormat(name),
    })),
    made({ value: name, bold: true }),
  ]);
  const sheet: Sheet = {
    id: newId("s"),
    name: say.title,
    rows: [heads.map((value) => made({ value, bold: true })), ...rows, ...totals],
    columnWidths: [WIDTHS.date, WIDTHS.seller, WIDTHS.number, ...Array.from({ length: sums }, () => WIDTHS.money), WIDTHS.currency, WIDTHS.file, WIDTHS.check],
    charts: [],
  };
  return recalculate([sheet])[0]!;
}
