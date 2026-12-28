import { fold } from "../language.js";
import type { Line } from "./sums.js";

/** What a page is: what it asks to pay counts, what it gives back is taken off, what it only offers is left out. */
export type Paper = "invoice" | "credit" | "offer" | "account";

const TITLES: ReadonlyArray<[Paper, string]> = [
  ["credit", "credit (?:note|memo|memorandum|invoice)|note de credit|(?:facture d')?avoir|refund(?: receipt)?|remboursement|recu de remboursement"],
  ["offer", "estimate|estimation|quot(?:e|ation)|price quote|soumission|devis|(?:facture )?pro ?-?forma(?: invoice)?|purchase order|bon de commande"],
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
const TOP = 40;

const plain = (cell: string): string => fold(cell).replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
/** Such words name a paper, never who sells. */
export const isTitle = (cell: string): boolean => FORMS.some(({ bare, numbered }) => bare.test(plain(cell)) || numbered.test(plain(cell)));

/**
 * The first title of the page, one that stands alone before one with a number: a credit note names the invoice it gives back.
 * « Purchase order » is also a heading on invoices: it is the title only when no invoice is named before it.
 */
export function paperOf(lines: readonly Line[]): Paper {
  const seen = lines.slice(0, TOP).flatMap(({ cells }) => cells.flatMap((cell, i): Array<{ paper: Paper; bare: boolean }> => {
    const text = plain(cell);
    const label = text.endsWith(":") || /^\S*\d\S*$/.test(cells[i + 1] ?? "");
    const title = FORMS.find((form) => form.bare.test(text) || form.numbered.test(text));
    return title ? [{ paper: title.paper, bare: !label && title.bare.test(text) }] : [];
  }));
  const title = seen.find(({ bare }) => bare) ?? seen[0];
  if (title?.paper !== "offer") return title?.paper ?? "invoice";
  return seen.slice(0, title.bare ? seen.indexOf(title) : undefined).some(({ paper }) => paper === "invoice") ? "invoice" : "offer";
}
