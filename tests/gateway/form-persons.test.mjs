// Several persons of one kind, and one answer in several boxes: each field gets its own, or nothing.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { p } from "./_box.mjs";
import { load } from "./_dist.mjs";
import { answers, formOf, LUC, NADIA, OMAR, ZOE } from "./_form.mjs";

const { factsIn } = await load("gateway/engine/form/facts.js");
const { match } = await load("gateway/engine/form/match.js");
const { fieldsOfPdf } = await load("gateway/engine/form/pdf.js");
const { piecesOf } = await load("gateway/engine/form/pieces.js");
const places = await load("gateway/engine/form/places.js");

const LISE = ["# Mother", "First name: Lise", "Last name: Roy", "Phone: 418 555-0111", "Email: lise@example.com"];
const AUNT = ["# Emergency contact", "Name: Rose Roy", "Phone: 418 555-0188", "Relationship: aunt"];
const NEIGHBOUR = ["# Emergency contact 2", "Name: Paul Côté", "Phone: 418 555-0199"];
/** Rows of a page: each label stands where its column does. */
const page = (...rows) => rows.flatMap((row, y) => (typeof row === "string" && row.startsWith("# ") ? [row] : [row].flat().map((cell, x) => {
  const [label, more = {}] = [cell].flat(1);
  return label && [label, { box: [0.05 + 0.3 * x, 0.05 + 0.03 * y, 0.2, 0.02], ...more }];
}).filter(Boolean)));
const each = (files, cases) => {
  for (const [rows, wanted] of cases) assert.deepEqual(answers(formOf(...page(...rows)), files), wanted, rows.map((row) => [row].flat().map((cell) => [cell].flat()[0]).join(" | ")).join(" / "));
};

describe("several persons", () => {
  it("under a title each, the first and the second of the files", () => {
    each([...ZOE, ...LISE, ...OMAR], [
      [["# Parent 1", "Name", "Phone", "# Parent 2", "Name", "Phone", "# Parent 3", "Name"], ["Lise Roy", "418 555-0111", "Omar Haddad", "418 555-0166", null]],
      [["# Parent/tuteur no 1", "Nom", "Lien avec l’enfant", "# Parent/tuteur no 2", "Nom", "Lien avec l’enfant"], ["Lise Roy", "mère", "Omar Haddad", "père"]],
      [["# Child 1", "First name", "# Child 2", "First name"], ["Zoé", null]],
      [["# Father", "Name", "# Mother", "Name"], ["Omar Haddad", "Lise Roy"]],
      [["# Background", ["Mother", "Town of birth"], ["Father", "Town of birth"]], ["Lise Roy", null, "Omar Haddad", null]],
      // The maker of the form took one for the other.
      [["# Child 1", "Child 1. Date of birth", "# Child 2", "Child 1. Date of birth"], ["14 June 2017", null]],
    ]);
    each([...ZOE, ...LISE, "# Stepmother", "Mother's name: Anne Côté"], [[["# Parent 1", "Mother's name", "# Parent 2", "Mother's name"], ["Lise Roy", "Anne Côté"]]]);
  });

  it("one parent asked, two in the files: what is said of one only is not written", () => {
    each([...ZOE, ...LISE, "Address: 8 Pine Road", ...OMAR, "Address: 8 Pine Road"], [[["# Child", "Name", "# Parent", "Name", "Email", "Address"], ["Zoé Haddad", null, null, "8 Pine Road"]]]);
    each([...ZOE, ...LISE], [[["# Child", "Name", "# Parent", "Name", "Email"], ["Zoé Haddad", "Lise Roy", "lise@example.com"]]]);
  });

  it("one beside the other, or one under the other", () => {
    each([...ZOE, ...LISE, ...OMAR, ...AUNT], [
      [["# Parents", ["Name", "Name"], ["Phone", "Phone"], ["Relationship to the child", "Relationship to the child"]], ["Lise Roy", "Omar Haddad", "418 555-0111", "418 555-0166", "mother", "father"]],
      [["# Parents", ["Last name", "First name"], "Phone", ["Last name", "First name"], "Phone"], ["Roy", "Lise", "418 555-0111", "Haddad", "Omar", "418 555-0166"]],
      [["# Parents", ["Name", "Name", "Emergency contact's name"], ["Phone", "Phone", "Phone"]], ["Lise Roy", "Omar Haddad", "Rose Roy", "418 555-0111", "418 555-0166", "418 555-0188"]],
      [["# Parents", ["Name", "Phone"], ["Name", "Phone"], ["Name", "Phone"]], ["Lise Roy", "418 555-0111", "Omar Haddad", "418 555-0166", null, null]],
      [["# Parents", "Last name", "First name", "Last name", "First name"], ["Roy", "Lise", "Haddad", "Omar"]],
      // Two pages: the second starts at the height of the first.
      [["# Parents", [["Name", { page: 1, box: [0.1, 0.5, 0.2, 0.02] }]], [["Phone", { page: 1, box: [0.1, 0.6, 0.2, 0.02] }]], [["Name", { page: 2, box: [0.5, 0.6, 0.2, 0.02] }]], [["Phone", { page: 2, box: [0.5, 0.7, 0.2, 0.02] }]]], ["Lise Roy", "418 555-0111", "Omar Haddad", "418 555-0166"]],
    ]);
  });

  it("by the number that a label gives", () => {
    each([...ZOE, ...LISE, ...OMAR, ...AUNT, ...NEIGHBOUR], [
      [["# Registration", ["Child's name", "Address"], "Parent/Guardian #1 Name", "Parent/Guardian #1 Phone", "Parent/Guardian #2 Name", "Parent/Guardian #2 Phone"], ["Zoé Haddad", null, "Lise Roy", "418 555-0111", "Omar Haddad", "418 555-0166"]],
      [["# Emergency contacts", ["Name 1", "Phone 1"], ["Name 2", "Phone 2"], ["Name 3", "Phone 3"]], ["Rose Roy", "418 555-0188", "Paul Côté", "418 555-0199", null, null]],
      [["# Emergency contact", "Name", "Phone"], [null, null]],
      [["# Registration", "Parent 2's name", "Parent 1's name"], ["Omar Haddad", "Lise Roy"]],
      [["# Emergency contacts", ["Name 2", "Phone 2"], ["Name 1", "Phone 1"]], [null, null, null, null]],
      [["# General", "Parent's name 1", "Emergency contact's name 2"], ["Lise Roy", "Rose Roy"]],
      [["# Emergency contacts", ["Name 1", "Relation to child 1"], ["Name 2", "Relation to child 2"]], ["Rose Roy", "aunt", "Paul Côté", null]],
    ]);
    each([...NADIA, "Phone 2: 418 555-0150"], [[["# About you", "Phone", "Phone 2", "Phone 3"], ["418 555-0123", "418 555-0150", null]]]);
    each([...ZOE, ...LISE], [[["# Parents", "Name", "Relationship to child 2"], ["Lise Roy", "mother"]]]);
    each(AUNT, [[["# Emergency contact", "Name", "Phone 1", "Phone 2"], ["Rose Roy", "418 555-0188", null]]]);
    each(["# Child 1", "First name: Léo", "# Child 2", "First name: Mia"], [[["# Child 2", "First name", "# Child 1", "First name"], ["Mia", "Léo"]]]);
    each(["# Child 1", "First name: Léo", "# Child 2", "First name: Mia"], [[["# Child 2", "Child 1. First name"], [null]]]);
    each(["# Child 2", "First name: Mia"], [[["# Child 1", "First name", "# Child 2", "First name"], [null, "Mia"]]]);
  });

  it("of two kinds in one part, each by its own name", () => {
    each([...ZOE, ...LISE, ...AUNT], [
      [["# General", "Child's name", "Parent's name", "Emergency contact's name", "Parent's phone", "Emergency contact's phone"], ["Zoé Haddad", "Lise Roy", "Rose Roy", "418 555-0111", "418 555-0188"]],
      [["# General", "Next of kin's name", "Emergency contact's name", "Next of kin's phone", "Emergency contact's phone"], [null, "Rose Roy", null, "418 555-0188"]],
    ]);
  });

  it("two employers stand in no order: the present one may come first or last", () => {
    each([...NADIA, "# Previous employer", "Name: Atelier Boréal", "# Current employer", "Name: Quincaillerie Morin"], [[["# Work", ["Employer's name", "Employer's name"]], ["Quincaillerie Morin", null]]]);
  });

  it("a spouse or a patient is one, though the part asks for the name again", () => {
    each([...NADIA, ...LUC, ...ZOE], [
      [["# Marriage", "Spouse's name", "Spouse's phone", "Spouse's name", "Spouse's date of birth"], ["Luc Baril", "418 555-0199", null, "9 July 1979"]],
      [["# Visit", "Patient's name", "Doctor", "Patient's name", "Patient's date of birth", "Parent's name"], ["Zoé Haddad", null, null, "14 June 2017", "Nadia Fortin"]],
    ]);
  });

  it("two adults of one home", () => {
    each([...NADIA, ...LUC], [[["# Adult 1", "Name", "# Adult 2", "Name"], [null, null]]]);
    each([...NADIA, ...ZOE, ...LISE], [[["# Home", "Adult's name", "Adult's phone", "Child's name"], ["Nadia Fortin", "418 555-0123", "Zoé Haddad"]]]);
  });

  it("children asked after the last parent, in the same part", () => {
    const files = [...LISE, ...OMAR, "# Children", "Child: Léa Roy", "Child: Tom Roy"];
    each(files, [
      [["# Parent 1", "Name", "Phone", "# Parent 2", "Name", "Phone", "Child 1", "Child 2"], ["Lise Roy", "418 555-0111", "Omar Haddad", "418 555-0166", "Léa Roy", "Tom Roy"]],
      [["# Child 1", "Name", "# Child 2", "Name", "Parent 1's name", "Parent 2's name"], ["Léa Roy", "Tom Roy", "Lise Roy", "Omar Haddad"]],
      [["# Parent 1", "Name", "Phone", "Name", "Child 1"], [null, null, null, "Léa Roy"]],
    ]);
  });

  it("the second home of a child is not the writer's", () => {
    each([...NADIA, ...ZOE], [
      [["# Second household (custody is shared)", "Address", "Phone", "Name"], [null, null, null]],
      [["# Child", "Name", "# Parent", "Parent's phone (other home)"], ["Zoé Haddad", null]],
      [["# Enfant", "Prénom", "# Parent", "Téléphone (deuxième foyer)", "Téléphone au travail"], ["Zoé", null, "418 555-0177"]],
      [["# Household", "Phone"], ["418 555-0123"]],
    ]);
  });

  it("whoever writes « my child » is the parent, unless the form asks for the writer and the writer's parents", () => {
    each([...NADIA, ...ZOE], [
      [["# Child", "Name", "# Parent 1", "Name", "Phone", "# Parent 2", "Name"], ["Zoé Haddad", "Nadia Fortin", "418 555-0123", null]],
      [["# Information about you", "Name", "# Parent 1", "Name"], ["Nadia Fortin", null]],
      [["# Child", "Name", "# Mother", "Name"], ["Zoé Haddad", null]],
      [["# Applicant", "Name", "# Parent or guardian", "Name", "Phone"], ["Nadia Fortin", null, null]],
    ]);
    assert.equal(answers(formOf("# Registration", "Name", "# Parent 1", "Name"), [...NADIA, ...ZOE]).at(-1), "Nadia Fortin");
    each([...NADIA, ...LUC], [
      [["# Parent 1", "Name"], [null]],
      [["# Adult / parent / guardian", "Name", "Phone", "Child's name"], ["Nadia Fortin", "418 555-0123", null]],
    ]);
  });

  it("as the files write them: under titles, by number, or one after the other", () => {
    const two = [["# Emergency contacts", ["Name 1", "Phone 1"], ["Name 2", "Phone 2"]], ["Rose Roy", "418 555-0188", "Paul Côté", "418 555-0199"]];
    each(["# Emergency contact A", "Name: Rose Roy", "Phone: 418 555-0188", "# Emergency contact B", "Phone: 418 555-0199", "Name: Paul Côté"], [two]);
    each(["Emergency contact 1 name: Rose Roy", "Emergency contact 1 phone: 418 555-0188", "Emergency contact 2 phone: 418 555-0199", "Emergency contact 2 name: Paul Côté"], [two]);
    each(["# Emergency contacts", "Name: Rose Roy", "Phone: 418 555-0188", "Name: Paul Côté", "Phone: 418 555-0199"], [two]);
    each(["# Emergency contact", "Name: Rose Roy", "Phone: 418 555-0188", "Name: Rose Roy", "Relationship: aunt"], [[["# Emergency contacts", ["Name 1", "Relationship 1"], ["Name 2", "Relationship 2"]], ["Rose Roy", "aunt", null, null]]]);
    each(["# Emergency contact", "Phone: 418 555-0188"], [[["# Emergency contact 1", "Phone", "# Emergency contact 2", "Phone"], ["418 555-0188", null]]]);
    each([...ZOE, "# Health", "Child's allergies: nuts"], [[["# Child 1", "First name", "Allergies", "# Child 2", "First name", "Allergies"], ["Zoé", "nuts", null, null]]]);
    each([...ZOE, ...LISE, "Relationship to the child: stepmother"], [[["# Parent 1", "Name", "Relationship to the child"], ["Lise Roy", "stepmother"]]]);
  });

  it("what the request says of a parent is given to neither of two", () => {
    const facts = (lines, kind) => factsIn({ kind: "text", blocks: lines.map((line, i) => p(`${kind}${i}`, line)) }, { sourcePath: "/ok/me.docx", fileName: "me.docx" }, "en");
    const got = (line, ...rows) => match(fieldsOfPdf(formOf(...page(...rows))), facts(["Email: nadia@example.com"], "f"), facts([line], "s")).found.size;
    const theirs = "Parent's phone: 418 555-0133";
    assert.deepEqual([got(theirs, "# Parent", "Phone"), got(theirs, "# Parent 1", "Phone", "# Parent 2", "Phone")], [1, 0]);
    assert.deepEqual([got("Phone: 418 555-0133", "# Parent", "Phone"), got("Phone: 418 555-0133", "# Adult or parent", "Phone")], [0, 1]);
  });

  it("the same asked twice of one person is answered by neither", () => {
    each([...ZOE, ...LISE, ...OMAR], [[["# Parents", ["Name", "Email", "Email"], ["Name", "Email", "Phone"]], ["Lise Roy", "lise@example.com", null, "Omar Haddad", null, "418 555-0166"]]]);
  });
});

describe("one answer in several boxes", () => {
  const born = (date) => ["First name: Nadia", "Last name: Fortin", `Date of birth: ${date}`];
  it("a date of birth, one part in each", () => {
    each(born("3 May 1980"), [
      [["# About you", ["Birth date. Month", "Day", "Year"]], ["05", "03", "1980"]],
      [["# About you", [["Year", { also: "Date of birth" }], "Month", ["Day", { most: 2 }]]], ["1980", "05", "03"]],
      [["# About you", ["Jour et mois de naissance; chiffre du jour", "Mois", ["Année de naissance", { most: 2 }]]], ["03", "05", "80"]],
      [["# About you", [["Month of birth", { type: "choice", options: ["April", "May"] }], ["Day of birth", { type: "choice", options: ["2", "3"] }], "Year of birth"]], ["May", "3", "1980"]],
      [["# About you", ["Month", "Day", "Year"]], [null, null, null]],
      [["# About you", ["Month of birth"], ["Day"]], [null, null]],
      [["# Spouse", ["Birth date. Month", "Day", "Year"]], [null, null, null]],
      [["# About you", [["Month of birth", { type: "choice", options: ["04", "05"] }], "Day", "Year"]], ["05", "03", "1980"]],
      // « Year », over a box for the whole date.
      [["# About you", [["Year", { also: "Date of birth. Year, 4 digits. Month, 2 digits. Day, 2 digits.", most: 8 }]]], ["19800503"]],
      // The dates of a stay, on the same line.
      [["# About you", ["Birth date. Month", "Day", "Month", "Day"]], ["05", "03", null, null]],
      [["# About you", ["Day of birth", "Month of birth", "Year of birth", "Day"]], ["03", "05", "1980", null]],
    ]);
    const at = (x) => ({ box: [x, 0.1, 0.1, 0.02] });
    assert.deepEqual(answers(formOf("# About you", ["Birth date. Month", at(0.1)], "# Stay", ["Day", at(0.3)], ["Year", at(0.5)]), born("3 May 1980")), [null, null, null]);
    each(born("03/05/1980"), [[["# About you", ["Birth date. Month", "Day", "Year"]], [null, null, null]]]);
    each([...born("3 May 1980"), ...LUC], [[["# About you", ["Spouse's birth date. Day", "Month", "Year"], "Phone"], ["09", "07", "1979", "418 555-0199"]], [["# About you", ["Spouse's month of birth", "Day", "Year"]], ["07", "09", "1979"]]]);
    each([...NADIA, ...ZOE], [[["# Student", "Name", "# Health", ["Month of birth", "Day", "Year"], "# Parent", "Name"], ["Zoé Haddad", "06", "14", "2017", "Nadia Fortin"]]]);
    each(ZOE, [[["# Student", "Name", "# Health", ["Month of birth", "Day", "Year"]], ["Zoé Haddad", "06", "14", "2017"]]]);
    each([...NADIA, ...ZOE], [[["# Student", "Name", "# About you", "Name", "# Health", "Date of birth"], ["Zoé Haddad", "Nadia Fortin", "3 May 1980"]]]);
  });

  it("the digits of a phone or of a social number, when the boxes hold exactly as many", () => {
    const [three, two, four] = [3, 2, 4].map((most) => ({ most, box: undefined }));
    const row = (label, ...sizes) => sizes.map(({ most }, i) => [i ? "" : label, { most, box: [0.1 + 0.1 * i, 0.1, 0.08, 0.02] }]);
    const files = [...NADIA, "Social security number: 000-12-3456", "Cell phone: +1 (418) 555-0142"];
    const got = (...fields) => answers(formOf("# About you", ...fields), files);
    assert.deepEqual(got(...row("Social security number", three, two, four)), ["000", "12", "3456"]);
    assert.deepEqual(got(...row("Cell phone", three, three, four)), ["418", "555", "0142"]);
    assert.deepEqual(got(...row("Cell phone", three, four)), [null, null]);
    assert.deepEqual(answers(formOf("# About you", ...row("Cell phone", three, four)), ["Cell phone: 555-0142"]), ["555", "0142"]);
    assert.deepEqual(got(...row("Cell phone", { most: 5 }, { most: 5 })), [null, null]);
    assert.deepEqual(got(...row("Cell phone", three, three, four, four)).slice(0, 3), ["418", "555", "0142"], "the fourth is for the extension");
    // Item 7 names someone, and the title over item 8 says nothing of whom.
    for (const who of ["7. Name of the neighbour that you ask about", "7. Name of the person whose file you want"]) {
      assert.deepEqual(answers(formOf("# Files of others", who, "# Fill in Part IV, if needed", "Phone", ...row("8. Social security number", three, two, four), "Date of birth"), files).slice(-4), [null, null, null, null], who);
    }
    assert.deepEqual(answers(formOf("# Files of others", "Name of the program", "# Taxes", ...row("Social security number", three, two, four)), files).slice(-3), ["000", "12", "3456"]);
    assert.deepEqual(answers(formOf("# Files of others", "7. Name of the neighbour", "# About you", ...row("Social security number", three, two, four)), files).slice(-3), ["000", "12", "3456"]);
    assert.deepEqual(answers(formOf("# Work", "Name", "Name of your employer", "# Taxes", ...row("Social security number", three, two, four)), files).slice(-3), ["000", "12", "3456"]);
    assert.deepEqual(answers(formOf("# Work", "Name", "# Other names used", "Name", "# Taxes", "Date of birth"), files), ["Nadia Fortin", null, "3 May 1980"]);
    const after = (...rest) => answers(formOf("# Files of others", "7. Name of the neighbour", ...rest), files).slice(1);
    assert.deepEqual(after("# Part IV", "Phone", "# Taxes", "Social security number"), ["418 555-0123", null]);
    assert.deepEqual(after("# Taxes", "Name", "Social security number"), ["Nadia Fortin", "000-12-3456"]);
    assert.deepEqual(after("# Taxes", "Your social security number", "Applicant's date of birth"), ["000-12-3456", "3 May 1980"]);
    assert.deepEqual(answers(formOf("# Where you live", "Name", "County of", "# Taxes", "Date of birth"), files), ["Nadia Fortin", null, "3 May 1980"]);
    assert.deepEqual(answers(formOf("# About you", "Social security number"), [...NADIA, ...AUNT, "# Identification", "Social security number: 000-12-3456"]), ["000-12-3456"], "in the files");
    const other = (label, most, x) => [label, { most, box: [x, 0.1, 0.08, 0.02] }];
    assert.deepEqual(got(other("Cell phone", 3, 0.1), other("Postal code", 3, 0.2), other("", 4, 0.3)), [null, null, null]);
    assert.deepEqual(got(...row("Social security number", three, three, three)), ["000", "123", "456"]);
    assert.deepEqual(got(...row("Cell phone", three, three, four), "Email"), ["418", "555", "0142", null]);
    assert.deepEqual(got(["Cell phone", { most: 3, box: [0.1, 0.1, 0.08, 0.02] }], ["", { most: 3, box: [0.5, 0.1, 0.08, 0.02] }], ["", { most: 4, box: [0.6, 0.1, 0.08, 0.02] }]), [null, null, null], "far from the first");
    assert.deepEqual(answers(formOf("# About you", ...row("Cell phone", three, three, four)), [...NADIA, "Cell phone: 418 555-0142 ext. 7"]), [null, null, null]);
  });
});

describe("a person that the form tells about, and does not name", () => {
  const files = [...NADIA, "Social security number: 000-12-3456"];
  const MINE = ["Nadia", "Fortin", "000-12-3456", "3 May 1980"];
  const four = (who, part = "# Request") => answers(formOf(part, `${who}. First name`, `${who}. Last name. 18 letters at most.`, "Social security number", "Date of birth"), files);

  it("has a first and a last name of their own, and the number after them is theirs", () => {
    for (const who of ["4. Name of the person whose file you want", "Name of an individual you would like to hear about", "Name of person to notify", "Nom de la personne dont vous voulez le dossier"]) {
      assert.deepEqual(four(who), [null, null, null, null], who);
      assert.deepEqual(answers(formOf("# Request", `${who}. First name`, `${who}. Last name`, "# Fill in Part IV, if needed", "Social security number"), files), [null, null, null], `${who}, and a title`);
      assert.deepEqual(answers(formOf(`# ${who}`, "First name", "Last name", "# Taxes", "Social security number"), files), [null, null, null], `${who}, as a title`);
    }
    for (const title of ["The person you ask about", "Person whose file you want", "Personne dont vous voulez le dossier"]) {
      assert.deepEqual(answers(formOf(`# ${title}`, "First name", "Date of birth"), files), [null, null], title);
    }
    assert.deepEqual(answers(formOf("# Request", "Address of the person you ask about. City"), files), [null]);
  });

  it("is the writer when it is who asks, who signs or who will be insured", () => {
    for (const who of ["4. Name of the person making this request", "Name of the individual who is signing", "Name of person to be insured", "Name of employee", "Name of individual", "Nom de la personne qui remplit ce formulaire"]) {
      assert.deepEqual(four(who), MINE, who);
    }
    for (const title of ["Person to be insured", "Individual tax return", "The person signing"]) assert.deepEqual(answers(formOf(`# ${title}`, "First name"), files), ["Nadia"], title);
  });
});

describe("a list of others", () => {
  const rows = (many, label = () => "Name") => Array.from({ length: many }, (_, i) => label(i + 1));
  it("« Name » on four lines, with nobody named over them, is not the person's; an address may take three", () => {
    each(NADIA, [
      [["# Who sails on the boat", ...rows(4)], [null, null, null, null]],
      [["# Who sails on the boat", ...rows(4, (i) => `Name ${i}`)], [null, null, null, null]],
      [["# The boat", ...rows(3, () => "Address")], [NADIA[3].slice(9), null, null]],
      [["# Who sails on the boat", ["Name", "Name", "Name", "Name"]], ["Nadia Fortin", null, null, null]],
      [["# You and your crew", ...rows(4)], ["Nadia Fortin", null, null, null]],
      [["# Personal information", ...rows(4)], ["Nadia Fortin", null, null, null]],
    ]);
    each([...NADIA, ...ZOE], [
      [["# Children", ...rows(4)], ["Zoé Haddad", null, null, null]],
      [["# The crew", ...rows(4, () => "Child's name")], ["Zoé Haddad", null, null, null]],
      [["# Identification", ...rows(4)], ["Nadia Fortin", null, null, null]],
    ]);
    each([...NADIA, "Employer: Atelier Boréal"], [[["# Work", ...rows(4, () => "Employer's name")], ["Atelier Boréal", null, null, null]]]);
  });
});

describe("an address on one line", () => {
  const boxes = ["# About you", "Address", "City", "Province or state", "Postal code"];
  const with_ = (address) => ["First name: Nadia", "Last name: Fortin", `Address: ${address}`];
  it("is given part by part, in Canada and in the United States", () => {
    for (const [line, ...parts] of [
      ["8 Pine Road, Troy, NY 12180", "8 Pine Road", "Troy", "NY", "12180"],
      ["8 Pine Road, apt. 4, New Haven, Connecticut 06511-1234", "8 Pine Road, apt. 4", "New Haven", "Connecticut", "06511-1234"],
      ["12, rue des Pins, Val-Brillant (Québec) G0J 3L0", "12, rue des Pins", "Val-Brillant", "Québec", "G0J 3L0"],
      ["2 Bay Street, St. John’s, Newfoundland and Labrador A1A 1A1", "2 Bay Street", "St. John’s", "Newfoundland and Labrador", "A1A 1A1"],
      ["3 Quay Road, Wolfville, Nouvelle-Écosse B4P 1A1", "3 Quay Road", "Wolfville", "Nouvelle-Écosse", "B4P 1A1"],
      ["8 Pine Road, Ontario, CA 91761", "8 Pine Road", "Ontario", "CA", "91761"],
    ]) each(with_(line), [[boxes, parts]]);
  });

  it("stays out of the street when the town in it cannot be read", () => {
    for (const line of ["8 Pine Road, Troy", "8 Pine Road, Troy 12180", "8 Pine Road, Troy, NY G6V 2B3"]) assert.equal(answers(formOf(...boxes), with_(line))[0], null, line);
    for (const line of ["8 Pine Road", "85, rue des Pins", "8 Pine Road, apt. B", "8 Pine Road, étage du haut"]) assert.equal(answers(formOf(...boxes), with_(line))[0], line, line);
    assert.deepEqual(answers(formOf("# About you", "Address"), with_("8 Pine Road, Troy")), ["8 Pine Road, Troy"], "one box takes it all");
    assert.equal(places.placeIn("8 Pine Road, Lévis, QC 12180"), null);
  });

  it("a label that says number and street, and no town, takes the street", () => {
    for (const label of ["Home address (number and street)", "Address (Street Name and Number)", "Enter Street Number and Name", "Number and street. 30 characters max.", "Adresse (numéro et rue)"]) assert.deepEqual(answers(formOf("# About you", label), NADIA), ["8 Pine Road"], label);
    for (const label of ["Address (number, street, city, state, ZIP code)", "Adresse (numéro, rue, ville)", "Address", "Street address", "Address (with apartment number)"]) assert.deepEqual(answers(formOf("# About you", label), NADIA), ["8 Pine Road, Lévis, QC G6V 2B3"], label);
    assert.deepEqual(answers(formOf("# About you", "Address", "City"), NADIA), ["8 Pine Road", "Lévis"]);
    assert.deepEqual(answers(formOf("# About you", "Address", "Phone", "# Birth", "City"), NADIA)[0], "8 Pine Road, Lévis, QC G6V 2B3");
  });

  it("a home of before takes nothing, and leaves the two homes of today their street", () => {
    const place = ["Street name and number", "City", "Postal code"];
    const got = (...rest) => answers(formOf("# Current home address", ...place, "# Mailing address", ...place, ...rest), NADIA);
    const today = ["8 Pine Road", "Lévis", "G6V 2B3", "8 Pine Road", "Lévis", "G6V 2B3"];
    const all = "List each place where you have lived in the last three years, wherever it was, excluding your current home address. Line 1. ";
    for (const rest of [["# Your prior residences", ...place], ["# Résidences antérieures", ...place], ["# Where you lived", ...place.map((label) => [label, { also: `${all}${label}` }])]]) {
      assert.deepEqual(got(...rest), [...today, null, null, null], rest[0]);
    }
    assert.deepEqual(answers(formOf("# Notice to give prior to a move", ...place), NADIA), today.slice(0, 3));
    assert.deepEqual(answers(formOf("# No previous visit needed", ...place), NADIA), today.slice(0, 3));
  });

  it("a home for others is not one's own home", () => {
    each(NADIA, [[["# About you", "Address of the nursing home. Town", "Address of the foster home. Postal code"], [null, null]], [["# About you", "Address of your home. Town"], ["Lévis"]]]);
  });

  it("a state is written as the form lists it", () => {
    const list = (options) => answers(formOf("# About you", ["State", { type: "choice", options }]), with_("8 Pine Road, Troy, NY 12180"));
    assert.deepEqual([list(["New Jersey", "New York"]), list(["NJ", "NY"]), list(["NJ"])], [["New York"], ["NY"], [null]]);
  });
});

it("a long sentence after « Child 1 » is still of the child", () => {
  const long = "Enter the date on which the child moved into the house, if it comes after the day on which you filled in the last form";
  assert.equal(piecesOf(`Child 1. ${long}`).about, "child 1");
  assert.equal(piecesOf(long).about, "");
});
