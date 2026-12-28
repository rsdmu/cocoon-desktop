// « Renée » and « Café Léo » say nothing of the language of a sheet: its headings and its words do.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { saying, setup } from "./_box.mjs";

const sheetOf = (...rows) => ({ kind: "sheet", sheets: [{ id: "sh1", name: "Sheet1", charts: [], rows: rows.map((row) => row.map((value) => ({ value }))) }] });
/** The language in which the model is spoken to, for this order on this sheet. */
async function spoken(order, sheet, values = {}) {
  const work = setup({ model: saying("Fine."), values });
  work.start(sheet);
  await work.ask(order);
  return /^Vous êtes/.test(work.model.calls[0].system) ? "fr" : "en";
}

const [EN, FR] = ["Add a column with the difference", "Ajoute une colonne avec la différence"];
const SHIFTS = sheetOf(["Employee", "Hours", "Rate"], ["Renée Caron", 7.5, 18.5], ["Zoé Hébert", 6, 19]);

describe("the language of a sheet", () => {
  for (const [what, sheet, en, fr] of [
    ["an English sheet of accented names stays English", SHIFTS, "en", "en"],
    ["also with a title above, and names of streets and markets", sheetOf(["Marché de la Gare"], ["Date", "Place", "Sales"], ["May 2", "Marché de la Gare", 412], ["May 3", "Café Corner lot", 380], ["May 9", "Île aux Cerfs", 95]), "en", "en"],
    ["headings that do not say leave it to the order", sheetOf(["Lot", "Total"], ["Renée", 4], ["Zoé", 5]), "en", "fr"],
    ["a French sheet stays French, by its headings", sheetOf(["Bénévole", "Rôle", "Légumes"], ["Luc Roy", "Cuisine", 4]), "fr", "fr"],
    ["also when they have no accent", sheetOf(["Produit", "Prix", "Vendu"], ["Tasse Éloïse", 12, 4], ["Bol Béatrice", 18, 2]), "fr", "fr"],
    ["or by the words under them", sheetOf(["Date", "Note"], ["2 mai", "Fête des bénévoles"], ["3 mai", "Impression des dépliants"]), "fr", "fr"],
    ["a word that French writes too proves nothing", sheetOf(["Produit", "Stock"], ["Thé vert", 4], ["Bière d’épinette", 2]), "fr", "fr"],
    ["nor does it alone", sheetOf(["Table", "Place"], ["Zoé Hébert", 4], ["Léo Roy", 2]), "en", "fr"],
    ["nor an email, a balance and a number", sheetOf(["No", "Client", "Email", "Balance"], [1, "Hélène Côté", "h.cote@example.org", 40]), "en", "fr"],
    ["nor what English writes too", sheetOf(["Tenant", "Rent", "Taxes", "Comment"], ["Éric Roy", 900, 40, null]), "en", "en"],
    ["nor Monday", sheetOf(["Mon", "Wed", "Hours"], ["Zoé", "Léo", 4]), "en", "en"],
    ["« Thé » is not « the », nor « Employée » « employee »", sheetOf(["Employée", "Thé"], ["Zoé Hébert", 4], ["Léa Côté", 2]), "fr", "fr"],
    ["a month in French is French", sheetOf(["Participant", "Date"], ["Zoé Roy", "1er juin"], ["Léo Caron", "12 juin"]), "fr", "fr"],
    ["a sheet without any accent is read as before", sheetOf(["Item", "2025", "2026"], ["Rent", 1200, 1250]), "en", "fr"],
  ]) {
    it(what, async () => assert.deepEqual([await spoken(EN, sheet), await spoken(FR, sheet)], [en, fr]));
  }

  it("what Cocoon adds is in that language, in a window in French too", async () => {
    const work = setup({ model: saying("TOTAL B BY A"), values: { locale: "fr" } });
    const doc = work.start(sheetOf(["Employee", "Hours"], ["Renée Caron", 7.5], [null, 3], ["Renée Caron", 6]));
    await work.ask("Add the total hours of each employee");
    const said = JSON.stringify(work.docs.changeSets(doc.id));
    assert.match(said, /\(blank\)/);
    assert.doesNotMatch(said, /\(vide\)/);
  });

  it("to translate, the goal is the other language", async () => {
    assert.equal(await spoken("Translate the sheet", SHIFTS), "fr");
    assert.equal(await spoken("Translate the sheet", sheetOf(["Employé", "Heures"], ["Luc Roy", 7])), "en");
    // Nothing says that these are English: they are read as before, and go to English.
    for (const sheet of [sheetOf(["Article", "Budget"], ["Café Zoé", 90], ["Hôtel Léo", 210]), sheetOf(["Participant", "Date"], ["Zoé Roy", "2 juillet"])]) {
      for (const order of ["Translate the sheet", "Traduis la feuille"]) assert.equal(await spoken(order, sheet), "en");
    }
  });

  it("asked for by name, the other language is the one", async () => {
    assert.equal(await spoken("Add a column with the difference, with its title in French", SHIFTS), "fr");
  });
});
