import { fold } from "../language.js";
import { amountsIn } from "./amounts.js";
import type { Line } from "./sums.js";

/** What a page is: what it asks to pay counts, what it gives back is taken off, what it only offers is left out. */
export type Paper = "invoice" | "credit" | "offer" | "account";

const TITLES: ReadonlyArray<[Paper, string]> = [
  ["credit", "credit (?:note|memo|memorandum|invoice)|note de credit|facture de credit|(?:facture d')?avoir|refund(?: receipt)?|remboursement|recu de remboursement"],
  ["offer", "estimate|estimation|quot(?:e|ation)|price quote|soumission|devis|(?:facture )?pro ?-?forma(?: invoice)?|(?:purchase|sales) order|order confirmation|bon de commande|confirmation de commande"],
  ["account", "statement of accounts?|account statement|etat de compte|releve de compte"],
  ["invoice", "(?:tax |sales |commercial )?(?:invoice|receipt|bill)|sales slip|facture|recu"],
];
/** Such a title stands alone, or with its number: « Credit note no. 5 ». « Quote accepted on May 3 » is no title. */
const WITH = String.raw`(?: ?(?:/|-) ?(?:invoice|facture|estimate|soumission|quote|devis|recu|receipt))?`;
const FORMS = TITLES.map(([paper, names]) => ({
  paper,
  bare: new RegExp(`^(?:${names})${WITH}$`),
  numbered: new RegExp(`^(?:${names}) ?(?:(?:no|nr|num|number|numero|id|date)\\b\\.?|n ?[°º]|#)? ?:? ?#?(?:$|(?=\\S*\\d)\\S{1,40}$)`),
}));
/** Alone on a line above the amounts, a title too. Below them, it is how a receipt was paid; beside « Debit », a column. */
const CREDIT = /^credit(?: ?(?:(?:no|number|numero)\b\.?|n ?[°º]|#) ?:? ?#?(?=\S*\d)\S{1,40})?$/;
const TOP = 40;

const plain = (cell: string): string => fold(cell).replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
/** Such words name a paper, never who sells. */
export const isTitle = (cell: string): boolean => CREDIT.test(plain(cell)) || FORMS.some(({ bare, numbered }) => bare.test(plain(cell)) || numbered.test(plain(cell)));

/**
 * The first title of the page, one that stands alone before one with a number: a credit note names the invoice it gives back.
 * « Purchase order » and « Credit » are also headings on invoices: they are the title only when no invoice is named before them.
 */
export function paperOf(lines: readonly Line[]): Paper {
  const top = lines.slice(0, TOP);
  const until = top.findIndex(({ text }) => amountsIn(text).length > 0);
  const columns = top.some(({ cells }) => cells.some((cell) => plain(cell) === "debit"));
  const seen = top.flatMap(({ cells }, n) => cells.flatMap((cell, i): Array<{ paper: Paper; bare: boolean; also?: true }> => {
    const text = plain(cell);
    if (CREDIT.test(text)) return cells.length === 1 && (until < 0 || n < until) && !columns ? [{ paper: "credit", bare: true, also: true }] : [];
    const label = /^\S*\d\S*$/.test(cells[i + 1] ?? "");
    const title = FORMS.find((form) => form.bare.test(text) || form.numbered.test(text));
    return title ? [{ paper: title.paper, bare: !label && title.bare.test(text) }] : [];
  }));
  const title = seen.find(({ bare }) => bare) ?? seen[0];
  if (!title || !(title.also || title.paper === "offer")) return title?.paper ?? "invoice";
  return seen.slice(0, title.bare ? seen.indexOf(title) : undefined).some(({ paper }) => paper === "invoice") ? "invoice" : title.paper;
}
