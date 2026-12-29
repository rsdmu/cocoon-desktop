// What code reads on an invoice: its day, who sells, its number, its amounts, and what it leaves to the person.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { invoicesIn } = await load("gateway/engine/invoices/read.js");
const { doubtsOf } = await load("gateway/engine/invoices/sheet.js");
const { asksForInvoices } = await load("gateway/engine/invoices/ask.js");

const source = { sourcePath: "/ok/a.pdf", fileName: "a.pdf" };
const pages = (...texts) => ({ kind: "source", mime: "application/pdf", pages: texts.map((text, i) => ({ number: i + 1, text, ocr: false })) });
const all = (content, locale = "en") => invoicesIn(typeof content === "string" ? pages(content) : content, source, locale);
const read = (content) => all(content)[0];
/** The values alone: date, seller, number, before tax, taxes, total, currency. */
const values = (one) => ({
  date: one.date?.value, seller: one.seller?.value, number: one.number?.value, before: one.before?.value,
  taxes: Object.fromEntries(Object.entries(one.taxes).map(([kind, tax]) => [kind, tax.value])), total: one.total?.value, currency: one.currency,
});
const amounts = (text) => { const { before, taxes, total } = values(read(text)); return { before, taxes, total }; };
const { amountsIn } = await load("gateway/engine/invoices/amounts.js");
const doubts = (text, locale = "en") => doubtsOf(all(text, locale)[0], locale);

const ROOF = `Toitures Belair inc.
45 rang Saint-Jean
Lévis QC G6V 2B3
Invoice | Invoice number: 2041
Invoice date: April 3, 2026
Due date: May 3, 2026
Bill to:
Cedar Housing Co-op
12 Maple Street
Description | Quantity | Price | Amount
Shingles | 4 | $50.00 | $200.00
Labour | 2 | $150.00 | $300.00
Subtotal | $500.00
GST (5%) | $25.00
QST (9.975%) | $49.88
Total | $574.88
GST No. 123456789 RT0001`;

describe("an invoice read by code", () => {
  it("gives each value, with its page and its line", () => {
    const one = read(ROOF);
    assert.deepEqual(values(one), { date: "2026-04-03", seller: "Toitures Belair inc.", number: "2041", before: 500, taxes: { GST: 25, QST: 49.88 }, total: 574.88, currency: "CAD" });
    assert.deepEqual(one.taxes.QST.from, { ...source, location: "page 1", excerpt: "QST (9.975%) | $49.88" });
    assert.deepEqual(doubts(ROOF), []);
  });

  it("reads a French one, with its commas and its spaces", () => {
    const text = `FACTURE\nPlomberie Roy ltée\nFacturé à : Coopérative du Parc\nFacture no : F-118\nDate : 7 mars 2026\nSous-total : 1 250,00 $\nTPS 5 % : 62,50 $\nTVQ 9,975 % : 124,69 $\nTotal : 1 437,19 $`;
    assert.deepEqual(values(read(text)), { date: "2026-03-07", seller: "Plomberie Roy ltée", number: "F-118", before: 1250, taxes: { GST: 62.5, QST: 124.69 }, total: 1437.19, currency: "CAD" });
    assert.deepEqual(doubts(text, "fr"), []);
  });

  it("reads two taxes on one line, and the amount after its base", () => {
    assert.deepEqual(amounts("Subtotal $100.00\nGST 5% on $100.00 : $5.00 QST 9.975% on $100.00 : $9.98\nTotal $114.98"), { before: 100, taxes: { GST: 5, QST: 9.98 }, total: 114.98 });
  });

  it("reads names in a column, then amounts in another", () => {
    assert.deepEqual(amounts("Sous-total\nTPS\nTVQ\nTotal\n100,00 $\n5,00 $\n9,98 $\n114,98 $"), { before: 100, taxes: { GST: 5, QST: 9.98 }, total: 114.98 });
    assert.deepEqual(amounts("Sous-total | TPS | TVQ | Total\n100,00 $ | 5,00 $ | 9,98 $ | 114,98 $"), { before: 100, taxes: { GST: 5, QST: 9.98 }, total: 114.98 });
  });

  it("under headings that are more than the amounts, takes only those that make the total", () => {
    const heads = "SALE | Holdback Subtotal | GST | QST | Total | Paid Discount DUE";
    assert.deepEqual(amounts(`${heads}\n100.00 $ 0.00 $ 100.00 $ 5.00 $ 9.98 $ 114.98 $ 0.00 $ 114.98 $`), { before: 100, taxes: { GST: 5, QST: 9.98 }, total: 114.98 });
    assert.deepEqual(amounts(`${heads}\n100.00 $ 0.00 $ 100.00 $ 5.00 $ 9.98 $ 117.98 $ 0.00 $ 117.98 $`), { before: undefined, taxes: {}, total: undefined });
  });

  it("takes no rate for an amount, nor the amount of what has no name", () => {
    assert.deepEqual(amountsIn("Tax 15.00% or 15,00 % of the price"), []);
    assert.deepEqual(amounts("Subtotal $100.00 Deposit received $40.00\nGST $5.00\nTotal $105.00"), { before: 100, taxes: { GST: 5 }, total: 105 });
  });

  it("reads the row of the totals under its columns", () => {
    assert.deepEqual(amounts("Item | Net | HST | Gross\nSoap | 40.00 | 5.20 | 45.20\nTowels | 60.00 | 7.80 | 67.80\nTotal | 100.00 | 13.00 | 113.00"), { before: 100, taxes: { GST: 13 }, total: 113 });
  });

  it("of several subtotals, takes the one that makes the total", () => {
    assert.deepEqual(amounts("Subtotal $112.00\nSubtotal $150.90\nSubtotal | $262.90\nTax 15% on $112.90 | $16.94\nTotal | $279.84"), { before: 262.9, taxes: { TAX: 16.94 }, total: 279.84 });
  });

  it("counts once a line that adds up the taxes, and adds two rates of one tax", () => {
    assert.deepEqual(amounts("Subtotal 100.00\nGST 5.00\nQST 9.98\nTotal taxes 14.98\nTotal 114.98"), { before: 100, taxes: { GST: 5, QST: 9.98 }, total: 114.98 });
    assert.deepEqual(amounts("Total HT 100,00 €\nTVA 5,5 % : 2,75 €\nTVA 20 % : 10,00 €\nTotal TTC 112,75 €"), { before: 100, taxes: { VAT: 12.75 }, total: 112.75 });
  });

  it("takes the total of the invoice, not what is left to pay nor what was added after", () => {
    assert.equal(amounts("Subtotal 100.00\nGST 5.00\nTotal 105.00\nDeposit 40.00\nBalance due 65.00").total, 105);
    const meal = "Subtotal 40.00\nGST 2.00\nQST 3.99\nTotal 45.99\nTip 7.00\nGrand total 52.99";
    assert.equal(amounts(meal).total, 45.99);
    assert.ok(doubts(meal).includes("The invoice also names a larger total: $52.99."));
  });

  it("does not take a rate, a number of the tax office, a phone or a quantity for an amount", () => {
    assert.deepEqual(amounts("GST No. 123456789 RT0001\nQST 1234567890 TQ0001\nTel. 418 555-0123\nTotal items 3\nTotal hours 12.50\nTax rate 15.00%\nTotal 20.00 $"), { before: undefined, taxes: {}, total: 20 });
  });

  it("reads thousands parted by a space, with or without a sign, beside its name or under it", () => {
    for (const text of ["Total 1 278.61", "Total 1 278,61 $", "Total 1 278.61 $", "Total | 1\u00a0278.61", "Total: 1 278.61", "Total\n1 278.61"]) assert.equal(amounts(text).total, 1278.61, text);
    const whole = { before: 12000, taxes: { GST: 600, QST: 1197 }, total: 13797 };
    assert.deepEqual(amounts("Subtotal | GST | QST | Total\n1 112.04 | 55.60 | 110.93 | 1 278.57"), { before: 1112.04, taxes: { GST: 55.6, QST: 110.93 }, total: 1278.57 });
    for (const text of ["Subtotal 12 000.00\nGST 600.00\nQST 1 197.00\nTotal 13 797.00", "Subtotal | GST | QST | Total\n12 000.00 | 600.00 | 1 197.00 | 13 797.00", "Subtotal\nGST\nQST\nTotal\n12 000.00\n600.00\n1 197.00\n13 797.00"]) {
      assert.deepEqual(amounts(text), whole, text);
      assert.ok(!doubts(text).some((one) => /which one|make/.test(one)), text);
    }
  });

  it("chooses nothing when the first figure may be a quantity, though the sum agrees both ways", () => {
    const row = "Subtotal GST QST Total\n1 112.04 55.60 110.93 1 278.57";
    assert.deepEqual(amounts(row), { before: undefined, taxes: { GST: 55.6, QST: 110.93 }, total: undefined });
    assert.ok(doubts(row).includes("Total: which one, $1,278.57 / $278.57?"));
    assert.ok(doubts(row).includes("Before tax: which one, $1,112.04 / $112.04?"));
    assert.equal(amounts("Total 2 1 278.61").total, undefined);
    const two = "Subtotal 2 100.00\nGST 5.00\nQST 9.98\nTotal 2 114.98";
    assert.deepEqual(amounts(two), { before: undefined, taxes: { GST: 5, QST: 9.98 }, total: undefined }, "the taxes say 100.00, the page says 2 100.00");
    assert.ok(doubts(two).includes("Total: which one, $2,114.98 / $114.98?"));
    assert.equal(amounts("Subtotal 2 100.00\nGST 1.00\nTotal 2 101.00").total, 2101, "a low tax says nothing by itself");
    assert.equal(amounts("Subtotal GST QST Total\n1 112.04 55.60 110.93 1 278.57 $").before, 1112.04, "the total has one reading");
    assert.ok(doubts("Total 2 1 234 567.00 USD").every((one) => !/which one/.test(one)), "a sign leaves one reading");
    assert.ok(doubts("Total 2 1 234 567.00\nUSD").includes("Total: which one, $1,234,567.00 / $234,567.00?"));
    assert.equal(amounts("Total 2 5 000.00").total, 5000);
  });

  it("knows a quantity when only the amount after it makes the sum", () => {
    assert.deepEqual(amounts("Subtotal 264.00\nGST 14.61\nTotal 1 278.61"), { before: 264, taxes: { GST: 14.61 }, total: 278.61 });
    const row = { before: 278.61, taxes: { GST: 13.93, QST: 27.79 }, total: 320.33 };
    assert.deepEqual(amounts("Qty Subtotal GST QST Total\n1 278.61 13.93 27.79 320.33"), row);
    assert.deepEqual(amounts("Item GST QST\nTotal 1 278.61 13.93 27.79 320.33"), row);
  });

  it("still names a larger total when the thousands are parted by a space", () => {
    assert.ok(doubts("Subtotal 1 112.04\nGST 55.60\nQST 110.93\nInvoice total 1 278.57\nTotal 1 400.00").includes("The invoice also names a larger total: $1,400.00."));
  });

  it("keeps the sign of a credit", () => {
    assert.deepEqual(amounts("Credit note CN-7\nSubtotal -$100.00\nGST -$5.00\nTotal -$105.00"), { before: -100, taxes: { GST: -5 }, total: -105 });
    assert.equal(amounts("Total ($105.00)").total, -105);
  });

  it("chooses nothing when two totals differ and nothing says which one it is", () => {
    const text = "Total 80.00 $\nTotal 95.00 $";
    assert.equal(amounts(text).total, undefined);
    assert.ok(doubts(text).includes("Total: which one, $95.00 / $80.00?"));
  });

  it("says in words that the sum does not agree, and changes no amount", () => {
    const text = "Subtotal $100.00\nGST $5.00\nQST $9.98\nTotal $124.98";
    assert.deepEqual(amounts(text), { before: 100, taxes: { GST: 5, QST: 9.98 }, total: 124.98 });
    assert.equal(doubts(text)[0], "The amount before tax and the taxes make $114.98, but the total says $124.98.");
    assert.equal(doubts("Sous-total 100,00 $\nTPS 5,00 $\nTotal 115,00 $", "fr")[0], "Le montant avant taxes et les taxes font 105,00\u00a0$, mais le total dit 115,00\u00a0$.");
  });
});

describe("what the paper is", () => {
  const papers = (text) => read(text).paper;

  it("a credit note is taken off, with its own number, also when it names the invoice it gives back", () => {
    const text = "Pine Tools inc.\nCredit note no. 5\nInvoice no. 1024\nSubtotal CA$100.00\nTax CA$15.00\nTotal CA$115.00";
    assert.deepEqual({ ...amounts(text), number: values(read(text)).number }, { before: -100, taxes: { TAX: -15 }, total: -115, number: "5" });
    assert.equal(doubts(text)[0], "A credit note: its amounts are taken off the total.");
    for (const title of ["NOTE DE CRÉDIT", "Avoir", "Credit memo", "REFUND RECEIPT", "Facture de crédit no 5", "Crédit no 5", "CRÉDIT", "Credit"]) assert.equal(amounts(`${title}\nFacture no 9\nTotal 114,98 $`).total, -114.98, title);
    assert.equal(amounts("CREDIT NOTE\nTotal -$115.00").total, -115);
    assert.equal(values(read("Crédit no 5\nFacture no 9\nTotal 114,98 $")).number, "5");
    assert.equal(papers("Invoice no. 1024\nCREDIT NOTE\nTotal $115.00"), "credit");
  });

  it("an estimate or an order is no invoice", () => {
    for (const title of ["ESTIMATE", "Quote no. 12", "Soumission no 12", "DEVIS", "Pro forma invoice", "Bon de commande", "Sales order", "Order confirmation no. 12", "Confirmation de commande"]) assert.equal(papers(`Pine Tools inc.\n${title}\nTotal $115.00`), "offer", title);
  });

  it("an invoice that names another paper is still an invoice", () => {
    for (const text of ["INVOICE\nInvoice no. 7\nCredit note no. 5 | -20.00\nTotal $95.00", "Pine Tools inc.\nInvoice #2041\nPurchase order | Terms\n4512 | 30 days\nTotal $115.00", "Quote no.: 12\nInvoice no.: 2041\nTotal $115.00", "Invoice no. 7\nCredit note | 5-A\nTotal $95.00", "Invoice no. 3\nA credit note is sent for each return.\nTotal $115.00", "Total $115.00", "Debit | Credit | Balance\n115.00 | | 115.00\nTotal $115.00", "Pine Tools inc.\nDebit\nCredit\nBalance\nTotal $115.00", "Corner Shop\nTotal $115.00\nCREDIT", "Corner Shop\nCredit | $115.00\nTotal $115.00", "Corner Shop\nTerms | Credit\nTotal $115.00", "Invoice no. 7\nCredit\nTotal $115.00"]) {
      assert.equal(papers(text), "invoice", text);
      assert.ok(amounts(text).total > 0, text);
    }
  });

  it("a statement of account says that it may count other invoices again", () => {
    assert.equal(doubts("ÉTAT DE COMPTE\nSolde dû 400,00 $", "fr")[0], "Un état de compte : il compte peut-être d’autres factures une seconde fois.");
  });

  it("is never who sells", () => {
    for (const title of ["Invoice no. 9", "Credit note no. 5", "Crédit no 5", "Soumission no 12"]) assert.equal(values(read(`${title}\nTotal $115.00`)).seller, undefined, title);
  });
});

describe("the day of an invoice", () => {
  const day = (text) => { const one = read(`${text}\nTotal $10.00`); return one.date?.value ?? one.dates; };
  it("is the one it calls so, not the day it is due, ordered or printed", () => {
    assert.equal(day("Invoice Date: 2026-02-10\nDue date: 2026-03-10\nOrder date: 2026-02-01"), "2026-02-10");
    assert.equal(day("Date d’échéance : 10 mars 2026\nDate de facturation : 10 février 2026"), "2026-02-10");
    assert.equal(day("Invoice Date: | Due Date: | Reference:\n2026-02-10 | 2026-03-10 | A1"), "2026-02-10");
    assert.equal(day("Facture n° 1187 du 2 juillet 2026"), "2026-07-02");
    assert.deepEqual(day("Payment due 2026-03-10"), []);
  });

  it("with two readings, is left to the person, unless the page itself says how it writes its days", () => {
    assert.deepEqual(day("Date: 03/05/2026"), ["03/05/2026"]);
    assert.ok(doubts("Date: 03/05/2026\nTotal $10.00").includes("Which date: 03/05/2026?"));
    assert.equal(day("Date: 03/05/2026\nDue date: 04/22/2026"), "2026-03-05");
    assert.equal(day("Date : 03/05/2026\nÉchéance : 22/05/2026"), "2026-05-03");
  });

  it("is not chosen among several", () => {
    assert.deepEqual(day("2026-02-10\n2026-04-11"), ["2026-02-10", "2026-04-11"]);
  });
});

describe("who sells", () => {
  const seller = (text) => { const { seller, guessed } = read(`${text}\nTotal $10.00`); return [seller?.value, guessed]; };
  it("is who the invoice names so", () => {
    assert.deepEqual(seller("INVOICE\nSold by: Harbour Tools\nBill to: Cedar Housing Inc."), ["Harbour Tools", false]);
    assert.deepEqual(seller("Seller | Buyer\nHarbour Tools | Cedar Housing Inc."), ["Harbour Tools", false]);
  });

  it("is the name that its own address on the web says", () => {
    assert.deepEqual(seller("Always at your service\nHarbour Tools\n8 Pier Road\nBill to\nCedar Housing Inc.\nQuestions? billing@harbourtools.ca"), ["Harbour Tools", false]);
  });

  it("may begin with « A »", () => {
    assert.deepEqual(seller("A. Tremblay inc.\nBill to: Cedar Housing Inc."), ["A. Tremblay inc.", false]);
  });

  it("is never who pays", () => {
    assert.deepEqual(seller("INVOICE\nBill to\nCedar Housing Inc.\n12 Maple Street"), [undefined, false]);
    assert.deepEqual(seller("Toitures Belair inc.\nBill to\nCedar Housing\n12 Maple Street\npay@cedarhousing.ca"), ["Toitures Belair inc.", false]);
  });

  it("is said to be a guess when it is only the first name of the page", () => {
    assert.deepEqual(seller("Harbour Tools\n8 Pier Road\nBill to\nCedar Housing"), ["Harbour Tools", true]);
    assert.ok(doubts("Harbour Tools\n8 Pier Road\nTotal $10.00").includes("The seller is the first name on the page."));
  });
});

describe("its number, its currency and its file", () => {
  it("reads the number beside or under its name, and never a date or an amount", () => {
    const number = (text) => read(`${text}\nTotal $10.00`).number?.value;
    assert.equal(number("Invoice INV/2026/03/0008"), "INV/2026/03/0008");
    assert.equal(number("Facture n° : A-77"), "A-77");
    assert.equal(number("Invoice # | Terms\n10442 | Net 30"), "10442");
    assert.equal(number("Invoice total | $12.00"), undefined);
    assert.equal(number("Invoice date | 2026-02-10"), undefined);
    assert.equal(number("Invoice Summary\n296664"), undefined);
  });

  it("says whose dollars they are only when the page does", () => {
    const currency = (text) => read(text).currency;
    assert.equal(currency("Total US$10.00"), "USD");
    assert.equal(currency("Total CA$10.00"), "CAD");
    assert.equal(currency("Total 10,00 €"), "EUR");
    assert.equal(currency("Total $10.00\nHalifax NS B3H 1A1"), "CAD");
    assert.equal(currency("Total $10.00\nSeattle, WA 98109"), "USD");
    assert.equal(currency("Total $10.00"), "$");
    assert.ok(doubts("Total $10.00").includes("Canadian or other dollars?"));
    assert.equal(currency("Total 10.00"), "");
  });

  it("finds several invoices in one PDF, by their numbers", () => {
    const page = (number, total) => `Harbour Tools Ltd.\nInvoice no. ${number}\nBill to\nCedar\nTotal $${total}`;
    const found = all(pages(page("A-1", "10.00"), "Terms of sale", page("A-2", "20.00")));
    assert.deepEqual(found.map((one) => [one.number.value, one.total.value, one.total.from.location]), [["A-1", 10, "page 1"], ["A-2", 20, "page 3"]]);
    assert.equal(all(pages(page("A-1", "10.00"), page("A-1", "10.00"))).length, 1);
  });

  it("takes no time on a page made to be slow", () => {
    const page = (bit, n) => pages(bit.repeat((20 * n) / bit.length), `${bit.repeat(30)}\n`.repeat(n));
    /** Only the time of this program: a computer that does something else meanwhile is not the code. */
    const timeOf = (bit, n, times) => {
      const start = process.cpuUsage();
      for (let i = 0; i < times; i++) all(page(bit, n));
      const { user, system } = process.cpuUsage(start);
      return Math.round((user + system) / 1000);
    };
    all(page("total ", 500));
    // One long page takes the time of four short ones; with its square, four times that. The same work stands on both sides:
    // the clock of Windows goes by steps of 16 ms, and says 0 for one short page. One good try of three is enough.
    for (const bit of ["1,", "total ", "Page 1 ", "original ", "tps/tvq ", "$ ", "(1 ", "a: ", "1 000 ", "Total | "]) {
      const seen = [];
      const straight = () => {
        const [short, full] = [timeOf(bit, 250, 4), timeOf(bit, 1000, 1)];
        seen.push(`${short} ms for four short pages, ${full} ms for a long one`);
        return full < short * 2 + 40;
      };
      assert.ok(straight() || straight() || straight(), `« ${bit} »: ${seen.join("; ")}`);
    }
  });
});

describe("the request", () => {
  it("is to put invoices in a new sheet, and nothing else", () => {
    for (const text of ["Put these invoices in a spreadsheet", "Can you make a table of these receipts, with the totals?", "Enter the attached bills in a sheet with the date, vendor, GST, QST and total", "Mets ces factures dans une feuille de calcul", "Peux-tu faire un tableau Excel avec ces 12 factures, une ligne par facture?", "Put these 3 attached invoices in Excel", "Extrais la date, le vendeur et le montant de chaque facture dans un tableau"]) assert.ok(asksForInvoices(text), text);
    for (const text of ["Make an invoice in Excel", "Fais une facture dans Excel", "Add these invoices to my spreadsheet", "Ajoute ces factures au tableau", "Put these invoices in a spreadsheet sorted by supplier", "Make a table of these invoices per supplier", "Put these invoices in a table and write to the accountant", "Don’t put these invoices in a spreadsheet", "Summarize these invoices", "Put these in a spreadsheet", "Un tableau des factures impayées", "List the invoices from 3 to 5 in a table", "List the invoices from three to five in a table", "Mets les factures 3 et 5 dans un tableau", "Put the invoices no. 12 in a table"]) assert.ok(!asksForInvoices(text), text);
  });
});
