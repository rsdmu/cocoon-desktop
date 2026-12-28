import type { LocaleCode } from "@cocoon/shared";
import type { Tax } from "./amounts.js";

/** What the sheet of the invoices says, in the language of the request. */
interface Words {
  title: string;
  date: string;
  seller: string;
  number: string;
  before: string;
  taxes: Record<Tax, string>;
  total: string;
  currency: string;
  file: string;
  check: string;
  noSum: (parts: string, total: string) => string;
  noTotal: string;
  noDate: string;
  whichDate: (days: string) => string;
  noSeller: string;
  guessed: string;
  noBefore: string;
  onlyTotal: string;
  which: (name: string, values: string) => string;
  more: (value: string) => string;
  photo: string;
  whoseDollars: string;
  noCurrency: string;
  /** Stands in the column of the currency: an empty one could not be summed apart. */
  unknown: string;
  twice: string;
  perhaps: (line: string) => string;
  credit: string;
  account: string;
  /** « $115.00 », when it was read. */
  offer: (total?: string) => string;
  notRead: string;
  notInvoice: string;
}

export const INVOICES: Record<LocaleCode, Words> = {
  en: {
    title: "Invoices",
    date: "Date", seller: "Seller", number: "Invoice no.", before: "Before tax", total: "Total", currency: "Currency", file: "File", check: "To check",
    taxes: { GST: "GST/HST", QST: "QST", PST: "PST", VAT: "VAT", TAX: "Tax" },
    noSum: (parts, total) => `The amount before tax and the taxes make ${parts}, but the total says ${total}.`,
    noTotal: "No total found.",
    noDate: "No invoice date found.",
    whichDate: (days) => `Which date: ${days}?`,
    noSeller: "No seller found.",
    guessed: "The seller is the first name on the page.",
    noBefore: "No amount before tax found.",
    onlyTotal: "Only the total was found, no tax.",
    which: (name, values) => `${name}: which one, ${values}?`,
    more: (value) => `The invoice also names a larger total: ${value}.`,
    photo: "Read from a picture: check the amounts.",
    whoseDollars: "Canadian or other dollars?",
    noCurrency: "No currency found.",
    unknown: "unknown",
    twice: "Given more than once, counted once.",
    perhaps: (line) => `Perhaps the same invoice as line ${line}: the total counts both.`,
    credit: "A credit note: its amounts are taken off the total.",
    account: "A statement of account: it may count other invoices again.",
    offer: (total = "its total") => `An estimate or an order, not an invoice: ${total} is not counted.`,
    notRead: "This file could not be read.",
    notInvoice: "No amount of an invoice found in this file.",
  },
  fr: {
    title: "Factures",
    date: "Date", seller: "Vendeur", number: "No de facture", before: "Avant taxes", total: "Total", currency: "Devise", file: "Fichier", check: "À vérifier",
    taxes: { GST: "TPS/TVH", QST: "TVQ", PST: "TVP", VAT: "TVA", TAX: "Taxe" },
    noSum: (parts, total) => `Le montant avant taxes et les taxes font ${parts}, mais le total dit ${total}.`,
    noTotal: "Aucun total trouvé.",
    noDate: "Aucune date de facture trouvée.",
    whichDate: (days) => `Quelle date : ${days}?`,
    noSeller: "Aucun vendeur trouvé.",
    guessed: "Le vendeur est le premier nom de la page.",
    noBefore: "Aucun montant avant taxes trouvé.",
    onlyTotal: "Seul le total a été trouvé, aucune taxe.",
    which: (name, values) => `${name} : lequel, ${values}?`,
    more: (value) => `La facture nomme aussi un total plus grand : ${value}.`,
    photo: "Lue sur une image : vérifiez les montants.",
    whoseDollars: "Dollars canadiens ou autres?",
    noCurrency: "Aucune devise trouvée.",
    unknown: "inconnue",
    twice: "Donnée plus d’une fois, comptée une fois.",
    perhaps: (line) => `Peut-être la même facture qu’à la ligne ${line} : le total compte les deux.`,
    credit: "Une note de crédit : ses montants sont retranchés du total.",
    account: "Un état de compte : il compte peut-être d’autres factures une seconde fois.",
    offer: (total = "son total") => `Une soumission ou une commande, pas une facture : elle n’est pas comptée (${total}).`,
    notRead: "Ce fichier n’a pas pu être lu.",
    notInvoice: "Aucun montant de facture trouvé dans ce fichier.",
  },
};
