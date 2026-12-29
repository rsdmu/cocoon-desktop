// A part of a form that names somebody: what stands in it is of them, also when only its title says so.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answers, formOf, LUC, NADIA, OMAR, ZOE } from "./_form.mjs";

const HOME = ["8 Pine Road", "Lévis", "G6V 2B3", "418 555-0123"];
const NOTHING = [null, null, null, null];
const LANGUAGES = {
  en: { fields: ["Street number and name", "City", "Postal code", "Phone"], where: "Mailing address and contact information", you: "Part 1. Information about you", name: "First name" },
  fr: { fields: ["Numéro et rue", "Ville", "Code postal", "Téléphone"], where: "Adresse postale et coordonnées", you: "Partie 1. Renseignements sur vous", name: "Prénom" },
};
const OTHERS = {
  en: ["Investor information", "Part 4. Investor", "Part 4. Information on qualified investors", "Part 4. Investors included in this request", "Information about the builder and their family", "Part 4. Spouse"],
  fr: ["Renseignements sur l’investisseur", "Partie 4. Investisseur", "Partie 4. Investisseurs admissibles", "Partie 4. Investisseurs visés par la demande", "Renseignements sur le constructeur et sa famille", "Partie 4. Conjoint"],
};
/** The writer's name in the first part, then the same questions as the reader of pages gives them: with these headings around. */
const after = ({ fields, you, name }, headings, files = NADIA) => answers(formOf(`# ${you}`, name, ...fields.map((label) => [label, headings])), files).slice(1);

for (const [language, words] of Object.entries(LANGUAGES)) describe(`a part that names somebody (${language})`, () => {
  const { fields, where, you, name } = words;

  it("the address under its title, or under a heading that stands in it, is not the writer's", () => {
    for (const part of OTHERS[language]) for (const headings of [{ title: part }, { title: part, near: [where] }, { title: where, over: part }, { title: where, within: part }]) assert.deepEqual(after(words, headings), NOTHING, JSON.stringify(headings));
  });

  it("two persons in one form: each address is of its own part", () => {
    const [mine, theirs] = [fields.map((label) => [label, { title: where, within: you }]), fields.map((label) => [label, { title: where, within: OTHERS[language][1] }])];
    assert.deepEqual(answers(formOf(...mine, ...theirs), NADIA), [...HOME, ...NOTHING]);
    const spouse = { title: where, within: OTHERS[language].at(-1) };
    assert.deepEqual(after(words, spouse, [...NADIA, ...LUC, "Address: 5 Quay Street, Troy, NY 12180"]), ["5 Quay Street", "Troy", "12180", "418 555-0199"]);
    // Their address is not known.
    assert.deepEqual(after(words, spouse, [...NADIA, ...LUC]), [null, null, null, "418 555-0199"]);
  });

  it("a part that names nobody, or the writer, changes nothing", () => {
    for (const within of ["", you, "Part 2. Your request", "Partie 2. Votre demande", "Part 3. Applicant", "Partie 3. Demandeur"]) assert.deepEqual(after(words, { title: where, within }), HOME, within);
    const again = (within) => [name, { title: "Identification", within }];
    assert.deepEqual(answers(formOf(again(you), again("Part 2. Your request")), NADIA), ["Nadia", null], "asked once more under the same heading");
    // The closest heading that names someone is the one that counts.
    assert.deepEqual(after(words, { title: language === "en" ? "Applicant's address" : "Adresse du demandeur", within: OTHERS[language][1] }), HOME);
  });

  it("the address after their name, in a heading like it, is theirs; after a spouse's or an emergency contact's it is the writer's", () => {
    const [investor, spouse] = [OTHERS[language][0], OTHERS[language].at(-1).split(". ")[1]];
    const [emergency, mine, birth] = language === "en" ? ["Emergency contact", "Applicant", "Date and place of birth"] : ["Personne à joindre en cas d’urgence", "Demandeur", "Date et lieu de naissance"];
    const following = (title, ...follows) => after(words, { title, follows: follows.map(([one, alone]) => ({ title: one, alone })) });
    for (const alone of [true, false]) {
      assert.deepEqual(following(where, [investor, alone]), NOTHING);
      assert.deepEqual(following(where, [birth, false], [investor, alone]), NOTHING, "farther up, over a heading that names nobody");
      assert.deepEqual(following(where, [mine, alone], [investor, true]), HOME, "the closest that names someone");
    }
    // « Your address » is the writer's, whoever stands before it.
    for (const alone of [true, false]) assert.deepEqual(following(language === "en" ? "Your address" : "Votre adresse", [investor, alone]), HOME);
    // Nothing is asked under « Spouse »: it is over the next heading.
    for (const who of [spouse, emergency]) assert.deepEqual([following(where, [who, true]), following(where, [who, false])], [NOTHING, HOME], who);
  });

  it("a part goes on over the page, and not over what the writer declares", () => {
    const [part, declaration] = [OTHERS[language][1], language === "en" ? "Declaration" : "Déclaration"];
    const follows = [{ title: part, alone: true }];
    for (const headings of [{ title: where, follows }, { title: "", near: [where], follows }, { title: "", follows }]) assert.deepEqual(after(words, headings), NOTHING, JSON.stringify(headings));
    for (const headings of [{ title: declaration, follows }, { title: "", near: [declaration], follows }]) assert.deepEqual(after(words, headings), HOME, JSON.stringify(headings));
    assert.deepEqual(after(words, { title: language === "en" ? "Applicant's declaration" : "Déclaration du demandeur", within: OTHERS[language].at(-1) }, [...NADIA, ...LUC]), HOME);
    assert.deepEqual(after(words, { title: OTHERS[language].at(-1), near: [language === "en" ? "Applicant's declaration" : "Déclaration du demandeur"] }, [...NADIA, ...LUC]), HOME, "in small letters");
  });

  it("a title far away, on another page, is over nothing here", () => {
    assert.deepEqual(answers(formOf(`# ${OTHERS[language][0]}`, name, ...fields.map((label) => [label, { title: where, page: 3 }])), NADIA), [null, ...HOME]);
  });
});

describe("the mother, asked at the head of a form and in a list", () => {
  const LISE = ["# Mother", "Name: Lise Roy", "Phone: 418 555-0111"];
  const row = (who, ...labels) => labels.map((label) => [label, { near: [who] }]);

  it("is the same one: her name is written in both", () => {
    for (const files of [[...ZOE, ...LISE, ...OMAR], ["Enfant : Zoé Haddad", "Mère : Lise Roy", "Téléphone de la mère : 418 555-0111", "Père : Omar Haddad", "Téléphone du père : 418 555-0166"]]) {
      for (const title of ["Fiche d’inscription", "Renseignements sur l’enfant", "Camp de jour", ""]) assert.deepEqual(answers(formOf(`# ${title}`, "Nom de la mère", "# Personnes à joindre", ...row("Mère", "Nom", "Téléphone"), ...row("Père", "Nom", "Téléphone")), files), ["Lise Roy", "Lise Roy", "418 555-0111", "Omar Haddad", "418 555-0166"], title);
      for (const title of ["Registration", "Information about the child", "Day camp", ""]) assert.deepEqual(answers(formOf(`# ${title}`, "Mother's name", "# People to call", ...row("Mother", "Name", "Phone"), ...row("Father", "Name", "Phone")), files), ["Lise Roy", "Lise Roy", "418 555-0111", "Omar Haddad", "418 555-0166"], title);
    }
  });

  it("has one address, or none that is known", () => {
    for (const [label, who, address] of [["Mother's address", "Mother", "Address"], ["Adresse de la mère", "Mère", "Adresse"]]) {
      const form = formOf("# Registration", label, "# People to call", ...row(who, address));
      assert.deepEqual(answers(form, [...NADIA, ...LISE, "Address: 5 Quay Street"]), ["5 Quay Street", "5 Quay Street"]);
      assert.deepEqual(answers(form, [...NADIA, ...LISE]), [null, null]);
    }
  });

  it("is nobody that the files do not name, and not the mother of another", () => {
    assert.deepEqual(answers(formOf("Nom de la mère", "# Personnes à joindre", ...row("Mère", "Nom")), [...ZOE, ...OMAR]), [null, null]);
    for (const [one, two] of [["Child 1", "Child 2"], ["Enfant 1", "Enfant 2"], ["Household 1", "Household 2"]]) for (const label of ["Mother's name", "Nom de la mère"]) assert.deepEqual(answers(formOf(`# ${one}`, label, `# ${two}`, label), LISE), [null, null], one);
    for (const other of ["Investor", "Spouse", "Investisseur", "Conjoint", "Second applicant"]) for (const label of ["Mother's name", "Nom de la mère"]) {
      assert.equal(answers(formOf("# Applicant", label, `# ${other}`, label), LISE)[1], null, other);
      assert.equal(answers(formOf(`# ${other}`, label, "# Applicant", label), LISE)[0], null, other);
    }
    for (const label of ["Mother's name", "Nom de la mère"]) assert.deepEqual(answers(formOf("# Registration", label, "# Cousin", label), LISE), [null, null]);
    // Of an emergency contact, there may be two.
    for (const label of ["Emergency contact's name", "Nom du contact d’urgence"]) assert.deepEqual(answers(formOf("# Registration", label, "# Outing", label), ["Emergency contact: Rose Roy"]), [null, null]);
    assert.deepEqual(answers(formOf("# Mother of the bride", "Name", "# Mother of the groom", "Name"), LISE), [null, null]);
  });
});
