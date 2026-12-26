// What the fields of real forms ask: long names, two names, parts of an address, the same person under two titles.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { p } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { factsIn } = await load("gateway/engine/form/facts.js");
const { askedBy, isOwn, isPersonal } = await load("gateway/engine/form/labels.js");
const { match } = await load("gateway/engine/form/match.js");
const { asField } = await load("gateway/engine/form/part.js");
const { fieldsOfPdf, fitting } = await load("gateway/engine/form/pdf.js");
const { dateLike } = await load("gateway/engine/form/dates.js");

/** « # Title » starts a part of the form; a list is a field that says more than its label. */
function formOf(...lines) {
  let title = "";
  return lines.flatMap((line, i) => {
    if (typeof line === "string" && line.startsWith("# ")) return (title = line.slice(2)), [];
    const [label, more = {}] = [line].flat();
    return [asField({ id: `f${i}`, page: 1, box: [0.1, 0.1, 0.2, 0.02], type: "text", value: "", label, title, ...more })];
  });
}
/** What each field gets: its answer, or null. */
function answers(form, lines) {
  const facts = factsIn({ kind: "text", blocks: lines.map((line, i) => (line.startsWith("# ") ? { ...p(`b${i}`, line.slice(2)), type: "heading", level: 2 } : p(`b${i}`, line))) }, { sourcePath: "/ok/me.docx", fileName: "me.docx" }, "en");
  const { found } = match(fieldsOfPdf(form), facts, []);
  const got = new Map([...found].map(([field, { value }]) => [field.blockId, value]));
  return form.map(({ id }) => got.get(id) ?? null);
}
const NADIA = ["First name: Nadia", "Last name: Fortin", "Date of birth: 3 May 1980", "Address: 8 Pine Road, Lévis, QC G6V 2B3", "Phone: 418 555-0123", "Work phone: 418 555-0177"];
const ZOE = ["# Child", "First name: Zoé", "Last name: Haddad", "Date of birth: 14 June 2017"];
const OMAR = ["# Father", "First name: Omar", "Last name: Haddad", "Phone: 418 555-0166"];

describe("the long name of a field", () => {
  it("says what is asked, of whom, and how to write it", () => {
    for (const [label, key, role = ""] of [
      ["Your family name. Up to 20 characters.", "last name"], ["Given name and middle initial", "first name"], ["Prénom et initiale(s)", "first name"], ["Part 2., Enter Family Name, if any", "last name"],
      ["Child 1. Postal code. 6 characters.", "postal code", "child"], ["New home address. Town.", "city", "new"], ["Nouvelle adresse. Ville.", "city", "new"], ["Mother's cell phone, 10 digits", "cell", "mother"],
      ["Choose your province from the list", "province"], ["Choisissez la province dans le menu.", "province"], ["Province ou territoire", "province"], ["3b Town, province, and postal code", "town line"],
      ["Date of birth as 2-digit day, 2-digit month", "birth date"], ["Naissance. Année, 4 chiffres. Mois, 2 chiffres.", "birth date"], ["Date de naissance. Année, 4 chiffres. Mois, 2 chiffres. Jour, 2 chiffres.", "birth date"],
      ["Phone (work)", "work phone"], ["Téléphone (maison)", "home phone"], ["Téléphone principal", "phone"], ["No. Ass. Maladie", "health card"], ["Town of birth", "birth city"], ["Social security number", "social security number"],
      ["Street address (number, street, and buzzer). See page 4.", "address"], ["Business name", "business name"], ["Nom de l’entreprise", "business name"], ["Company", "organization"],
      ["Name of the taxpayer. If you own a shop alone, write your own name here, then the name of the shop on the line under this one, as it stands on the permit that the town gave you.", "name"],
      ["Translator's phone", "phone", "interpreter"], ["Health insurance number", "health card"], ["Common-law partner's first name", "first name", "spouse"], ["Dependant's name", "name", "family"], ["Relationship to the child", "relationship"], ["Lien avec l’enfant", "relationship"],
      ["☐ Mr ☐ Mrs Last name(s)", "last name"], [") Cell number: (", "cell"], ["Petitioner/Applicant legal last name", "last name"], ["Province / Territoire", "province"], ["Phone numbers. Business. 10 digits.", "work phone"], ["Téléphones. Résidence.", "home phone"],
    ]) assert.deepEqual([askedBy(label)?.known ? askedBy(label).key : null, askedBy(label)?.role ?? ""], [key, role], label);
    assert.equal(askedBy("Téléphone au bureau. Poste.").known, false, "in French, also the job");
    assert.equal(askedBy("Poste actuel").key, "job");
    assert.equal(askedBy("Renseignements sur l’emploi. Poste.").key, "job");
    for (const label of ["Other, please specify", "Étudiant – précisez", "Autres: spécifiez"]) assert.equal(askedBy(label), null, label);
  });

  it("tells an initial of a name from a paper to sign", () => {
    for (const label of ["First name and initial", "Middle initial", "Prénom et initiale"]) assert.equal(isPersonal(label), false, label);
    for (const label of ["Initials", "Initials of the parent", "Certification. Name.", "Signature"]) assert.equal(isPersonal(label), true, label);
  });

  it("gives way to what the page prints when it says too little", () => {
    const shown = (label, also, more = {}) => asField({ id: "a", label, also, type: "text", value: "", page: 1, box: [], ...more });
    assert.equal(shown("Fill in line four", "Town").label, "Town");
    assert.equal(shown("Translator's address", "Address").label, "Translator's address");
    assert.equal(shown("Dog walker's address", "Address").label, "Dog walker's address");
    assert.equal(shown("Name", "Born (DD/MM/YYYY)").label, "Name");
    assert.equal(shown("Date of birth", "Born (DD/MM/YYYY)").label, "Date of birth (DD/MM/YYYY)");
    assert.equal(shown("Date of birth (YYYY-MM-DD)", "Born (DD/MM/YYYY)").label, "Date of birth (YYYY-MM-DD)");
    assert.equal(shown("Favourite colour", "Line 4").label, "Favourite colour");
    assert.deepEqual(Object.keys(shown("Town", "", { title: "Home", near: ["Please print"] })).filter((key) => ["also", "title", "near"].includes(key)), []);
  });
});

describe("the part a field stands in", () => {
  const part = (near, title) => asField({ id: "a", label: "Town", type: "text", value: "", page: 1, box: [], near, title }).part;
  it("is the closest line that says whom it is about, else the heading", () => {
    assert.equal(part(["Please print", "Mother"], "Family"), "Mother");
    assert.equal(part(["Please print"], "Emergency contact"), "Emergency contact");
    assert.equal(part(["Contact details", "Mother"], "Family"), "Mother");
    assert.equal(part(["Player no. 2"], "Parent"), "Player no. 2");
    assert.equal(part(["Players bring their own skates"], "Parent"), "Parent");
    assert.equal(part(["Write an email address for news of the program"], "Player"), "Player");
    assert.equal(part(["Please write about the mother"], "Player"), "Please write about the mother");
    assert.equal(part(["About you", "Mother"], "Family"), "About you");
    assert.equal(part([], ""), undefined);
    assert.equal(part(["For office use only", "Mother"], "Family"), "For office use only");
    assert.equal(part(["Fill in only if it is different from your home."], "Where we write to you"), "Where we write to you (if different)");
    assert.equal(part(["Fill in only if it is different."], "Mailing address (if different)"), "Mailing address (if different)");
    assert.equal(part(["À remplir si l’adresse est différente."], "Adresse postale"), "Adresse postale (si différente)");
    assert.equal(part(["Place of birth", "Print clearly"], "About you"), "Place of birth");
    for (const [near, title] of [[["Place of birth", "Mother"], "Family"], [["Place of birth"], "Mother"]]) assert.equal(part(near, title), "Mother. Place of birth");
  });

  it("over a town, a province and a country, may be the place of birth", () => {
    const form = formOf("# About you", ["Town", { near: ["Place of birth"] }], ["Country", { near: ["Place of birth"] }], ["Phone", { near: ["Place of birth"] }], ["Town", { near: ["Place of birth"], id: "home" }]);
    assert.deepEqual(answers(form, [...NADIA, "Town of birth: Matane"]), ["Matane", null, "418 555-0123", "Lévis"]);
    const born = ["# Place of birth", "Town: Matane", "Phone: 418 555-0123"];
    assert.deepEqual(answers(formOf("Town", "Phone", "Town of birth"), born), [null, "418 555-0123", "Matane"]);
    assert.deepEqual(answers(formOf("Town of birth", "# Mother", "Town of birth"), ["# Mother", "First name: Lise", "Place of birth:", "Town: Matane"]), [null, "Matane"]);
    const hers = formOf("# Mother", ["Town", { near: ["Place of birth"] }], ["Phone", { near: ["Place of birth"] }]);
    assert.deepEqual(answers(hers, ["Phone: 418 555-0123", "Place of birth: Matane"]), [null, null]);
    assert.deepEqual(answers(hers, ["# Mother", "Phone: 418 555-0188", "Place of birth: Gaspé"]), ["Gaspé", "418 555-0188"]);
    assert.deepEqual(answers(form, [...NADIA, "Place of birth: Matane"]).slice(0, 2), ["Matane", null]);
    assert.deepEqual(answers(form, [...NADIA, "Place of birth: Matane, Canada"]).slice(0, 2), [null, null], "which is the town is not said");
  });
});

describe("one person, asked in several places", () => {
  it("an address to write to and a home are often one", () => {
    const form = formOf("# Home address", "Street", "Town", "# Mailing address", "Street", "Town");
    assert.deepEqual(answers(form, NADIA), ["8 Pine Road, Lévis, QC G6V 2B3", "Lévis", "8 Pine Road, Lévis, QC G6V 2B3", "Lévis"]);
    const other = formOf("# Home address", "Town", "# Mailing address (if different)", "Town");
    assert.deepEqual(answers(other, NADIA), ["Lévis", null], "left as the form says");
    const both = ["Town: Lévis", "Postal code: G6V 2B3", "# Mailing address", "Town: Laval"];
    assert.deepEqual(answers(other, both), ["Lévis", "Laval"]);
    assert.deepEqual(answers(formOf("# Home address", "Town", "Postal code", "# Mailing address", "Town", "Postal code"), both), ["Lévis", "G6V 2B3", "Laval", null], "two addresses are never mixed");
    assert.deepEqual(answers(formOf("# About you", "Town"), both), [null], "which of the two is not said");
    for (const [one, two] of [["Cottage", "Boat"], ["Mailing address of the cottage", "Mailing address of the boat"]]) assert.deepEqual(answers(formOf(`# ${one}`, "Town", `# ${two}`, "Town"), NADIA), [null, null], "two places, and nobody knows which");
  });

  it("the same person keeps one name under two titles that say so", () => {
    const names = (...titles) => formOf(...titles.flatMap((title) => [`# ${title}`, "First name"]));
    assert.deepEqual(answers(names("1. About you", "4. Personal information (continued)"), NADIA), ["Nadia", "Nadia"]);
    assert.deepEqual(answers(names("Information about you", "Lodge"), NADIA), ["Nadia", null]);
    assert.deepEqual(answers(names("The lodge", "Lodge"), NADIA), ["Nadia", "Nadia"]);
    assert.deepEqual(answers(names("The child", "2. Identification of the child"), ZOE), ["Zoé", "Zoé"]);
    for (const titles of [["Child 1", "Child 2"], ["Part A", "Part B"], ["Contact", "Lodge"]]) assert.deepEqual(answers(names(...titles), [...NADIA, ...ZOE]), [null, null], titles.join());
    assert.deepEqual(answers(names("Child", "Other child"), ZOE), ["Zoé", null], "the files say « Child » too");
    assert.deepEqual(answers(names("The child", "Other child"), ["# My daughter", ...ZOE.slice(1)]), [null, null]);
    assert.ok(isOwn("Home address and contact details") && !isOwn("Contact at the school"));
  });

  it("under one title, someone else « if different » is someone else", () => {
    const form = formOf("# Tenant of the boat", "First name", ["Person who pays. First name.", { near: ["Fill in only if different"] }]);
    assert.deepEqual(answers(formOf("# Boat", "First name", ["Who pays. First name.", { near: ["Fill in only if different"] }]), NADIA), ["Nadia", null]);
    assert.equal(answers(form, NADIA)[1], null);
  });

  it("an answer to copy from an earlier part is copied", () => {
    const form = formOf("# Part 1", "Last name", "# Supplement", "Last name from section 1", "# Annexe", "Nom de famille de la section 1");
    assert.deepEqual(answers(form, NADIA), ["Fortin", "Fortin", "Fortin"]);
  });
});

describe("whose answer it is", () => {
  it("who takes part is the child of the files, on a form that also asks for an adult", () => {
    const form = formOf("# Parent", "Phone", "# Participant", "First name", "Date of birth");
    assert.deepEqual(answers(form, [...ZOE, ...OMAR]), ["418 555-0166", "Zoé", "14 June 2017"].map((value, i) => (i ? value : null)));
    assert.deepEqual(answers(form, [...NADIA, ...ZOE]).slice(1), [null, null], "the parent or the child: not said");
    assert.deepEqual(answers(form, NADIA).slice(1), ["Nadia", "3 May 1980"]);
    assert.deepEqual(answers(formOf("# Participant", "First name"), [...NADIA, ...ZOE]), ["Nadia"]);
    assert.deepEqual(answers(formOf("# Participant", "First name"), ZOE), [null], "nothing says that a child takes part");
    assert.deepEqual(answers(formOf("# Main contact", "Last name", "# Player", "Last name"), [...NADIA, ...ZOE]), [null, null], "the player may be either");
    const contact = formOf("# Main contact", "Last name", "# Player", "Last name");
    assert.deepEqual(answers(contact, ZOE), [null, "Haddad"]);
    assert.deepEqual(answers(formOf("# Parent", "Phone", "# Hockey", "Camper's first name", "Nom de la joueuse"), ZOE), [null, "Zoé", "Zoé Haddad"]);
    assert.deepEqual(answers(formOf("Adult's first name", "Player's first name"), [...NADIA, ...ZOE]), ["Nadia", null]);
  });

  it("« your » is not the child, « applicant » is not the employer, and a second reference is another", () => {
    const form = formOf("# About you", "Your date of birth", "# Child", "First name");
    assert.deepEqual(answers(form, ZOE), [null, "Zoé"]);
    assert.deepEqual(answers(formOf("# Permission given to the employer", "Applicant's name", "Name"), [...NADIA, "Employer: Lévis Library"]), ["Nadia Fortin", "Lévis Library"]);
    assert.deepEqual(answers(formOf("Reference 1", "Reference 2"), ["Reference: Omar Haddad"]), ["Omar Haddad", null]);
    assert.deepEqual(answers(formOf("Employer", "Applicant's phone"), [...NADIA, "Employer: Lévis Library"]), ["Lévis Library", "418 555-0123"]);
    assert.deepEqual(answers(formOf("Reference 2"), ["Reference: Omar Haddad"]), [null]);
    assert.deepEqual(answers(formOf("Reference 2"), ["Reference 2: Lise Roy"]), ["Lise Roy"]);
    assert.deepEqual(answers(formOf("Nom de l’entreprise", "Employeur"), ["Employeur : Biblio Lévis"]), [null, "Biblio Lévis"]);
    assert.deepEqual(answers(formOf("Business name"), ["Company: Pine Boats"]), ["Pine Boats"]);
    assert.deepEqual(answers(formOf("# Other people allowed to pick up the child", "First name", "# Persons authorized to pick up your child", "First name"), ZOE).at(-1), null);
    assert.deepEqual(answers(formOf("Relationship to guest #1", "Relationship to guest #2"), ["# Emergency contact", "Name: Lise Roy", "Relationship: aunt"]), [null, null]);
  });

  it("what comes after « Apartment » or « PO box » is still the person's", () => {
    for (const label of ["Apartment number, if any", "PO box", "Country of residence", "For visitors only Country of permanent residence", "Pays de résidence permanente", "Réservé aux visiteurs Pays de résidence", "Other last names used", "Case postale"]) assert.deepEqual(answers(formOf(label, "Town"), NADIA), [null, "Lévis"], label);
  });

  it("after a parent, the phone of a job is of the parent's employer, whatever stands between", () => {
    const me = [...NADIA.slice(0, 2), "# Current job", "Employer: Lévis Library", "Position: Clerk", "Phone: 418 555-0100"];
    assert.deepEqual(answers(formOf("# Mother", "First name", "# Current job", "Employer", "Phone"), me), [null, null, null]);
    assert.deepEqual(answers(formOf("# Mother", "First name", "# Address", "Town", "# Current job", "Employer", "Phone"), me), [null, null, null, null]);
    assert.deepEqual(answers(formOf("# Mother", "First name", "# About you", "Town", "# Current job", "Employer", "Phone"), me), [null, null, "Lévis Library", "418 555-0100"]);
  });

  it("a registration form is of whoever fills it in, or of the young person it names", () => {
    assert.deepEqual(answers(formOf("# Course registration form", "First name"), NADIA), ["Nadia"]);
    assert.deepEqual(answers(formOf("# Formulaire d’inscription au cours", "Prénom"), NADIA), ["Nadia"]);
    assert.deepEqual(answers(formOf("# Course", "Name"), NADIA), [null], "the name of the course");
    assert.deepEqual(answers(formOf("# Teen course registration form", "First name"), [...NADIA, ...ZOE]), ["Zoé"]);
    assert.deepEqual(answers(formOf("Nom de jeune fille", "Prénom"), NADIA), [null, "Nadia"]);
    for (const title of ["Adult / parent / guardian", "Adulte ou tuteur"]) assert.deepEqual(answers(formOf(`# ${title}`, "Phone"), NADIA), ["418 555-0123"], title);
    for (const title of ["Parent / guardian", "Adult allowed to pick up, or friend", "Adult and doctor"]) assert.deepEqual(answers(formOf(`# ${title}`, "Phone"), NADIA), [null], title);
  });

  it("who signs a certificate, and the country of a passport, are not the person nor their home", () => {
    assert.deepEqual(answers(formOf("# Certification (required)", "Name", "Phone"), NADIA), [null, null]);
    assert.deepEqual(answers(formOf("# Certification of the boat", "Phone"), NADIA), ["418 555-0123"]);
    const home = [...NADIA, "Country: Canada"];
    for (const title of ["Countries of citizenship", "Nationalité", "Destination of the trip"]) assert.deepEqual(answers(formOf(`# ${title}`, "Country"), home), [null], title);
    assert.deepEqual(answers(formOf("# About you", "Country"), home), ["Canada"]);
    assert.deepEqual(answers(formOf("# Travel", "Phone"), home), ["418 555-0123"]);
  });

  it("« Home » is a phone beside a phone only", () => {
    assert.deepEqual(answers(formOf("Cell", "Work"), [...NADIA, "Cell: 418 555-0150"]), ["418 555-0150", "418 555-0177"]);
    assert.deepEqual(answers(formOf("# Phone numbers", "Work"), NADIA), ["418 555-0177"]);
    assert.deepEqual(answers(formOf("Phone numbers. Business.", "Name"), NADIA), ["418 555-0177", "Nadia Fortin"]);
    assert.deepEqual(answers(formOf("Name", "Work"), NADIA), ["Nadia Fortin", null]);
  });
});

describe("an answer in several fields, or in one", () => {
  it("a family name comes first where the form says so", () => {
    const one = ["Name: Nadia Fortin"];
    assert.deepEqual(answers(formOf("(Print) Player's surname, first name"), one), ["Fortin, Nadia"]);
    assert.deepEqual(answers(formOf("Last name and first name"), one), ["Fortin Nadia"]);
    assert.deepEqual(answers(formOf("Nom, prénom"), NADIA), ["Fortin, Nadia"]);
    assert.deepEqual(answers(formOf("Surname, first name"), ["Name: Nadia Anne Fortin"]), ["Nadia Anne Fortin"], "which is the family name is not said");
    for (const label of ["Name", "First name and last name"]) assert.deepEqual(answers(formOf(label), one), one.map((line) => line.slice(6)), label);
  });

  it("a mailing address leaves the town to its own field too", () => {
    assert.deepEqual(answers(formOf("Mailing address", "Town", "Postal code"), NADIA), ["8 Pine Road", "Lévis", "G6V 2B3"]);
    assert.deepEqual(answers(formOf("Mailing address", "Town"), NADIA), ["8 Pine Road, Lévis, QC G6V 2B3", "Lévis"]);
  });

  it("a number and a street share an address; a town line holds three things", () => {
    assert.deepEqual(answers(formOf("Number", "Street", "Town, province, and postal code"), NADIA), ["8", "Pine Road", "Lévis, QC G6V 2B3"]);
    assert.deepEqual(answers(formOf("Numéro", "Rue"), ["Adresse : 12-B, rue des Pins"]), [null, null]);
    assert.deepEqual(answers(formOf("Numéro", "Rue"), ["Adresse : 12, rue des Pins"]), ["12", "rue des Pins"]);
    assert.deepEqual(answers(formOf("Number", "Street"), ["Address: 12 Pine Road, apt. 4"]), [null, null], "nobody says where the apartment goes");
    for (const one of ["12 Pine Road, Matane", "12 Pine Road unit B"]) assert.deepEqual(answers(formOf("Number", "Street"), [`Address: ${one}`]), [null, null], one);
    assert.deepEqual(answers(formOf("Numéro", "Nom de la rue"), ["Adresse : 12, rue des Pins"]), ["12", "rue des Pins"]);
    assert.deepEqual(answers(formOf("# Lodge", "Number", "# Home address", "Street"), ["Address: 12 Pine Road"]), [null, "12 Pine Road"]);
    assert.deepEqual(answers(formOf("Number", "Phone"), NADIA), [null, "418 555-0123"]);
    assert.deepEqual(answers(formOf("City, state, and ZIP code"), ["City: Lévis"]), [null]);
  });

  it("a date is turned when it can be read in one way only, and never put in the wrong order", () => {
    for (const [said, label, wanted] of [["05/31/2012", "(YYYY-MM-DD)", "2012-05-31"], ["31/05/2012", "(MM/DD/YYYY)", "05/31/2012"], ["04/04/2012", "(YYYY-MM-DD)", "2012-04-04"], ["05/06/2012", "(YYYY-MM-DD)", "05/06/2012"], ["13/31/2012", "(YYYY-MM-DD)", "13/31/2012"], ["31 May 2012", "(month / day / year)", "05/31/2012"], ["2012-05-31", "(jour-mois-année)", "31-05-2012"]]) assert.equal(dateLike(said, label), wanted, said);
    const born = { type: "text", most: 8, label: "Date of birth. Year, 4 digits. Month, 2 digits. Day, 2 digits." };
    assert.deepEqual([fitting(born, "birth date", "2012-05-31"), fitting(born, "birth date", "05/06/2012"), ...["05/06/2012", "2012-06-05"].map((day) => fitting({ ...born, label: "Born" }, "birth date", day))], ["20120531", null, "05062012", "20120605"]);
    assert.deepEqual(answers([{ id: "f", page: 1, box: [], value: "", part: "", ...born }], ["Date of birth: 3 May 1980"]), ["19800503"]);
  });
});
