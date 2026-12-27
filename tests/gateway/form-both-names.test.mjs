// A field has the name that is printed and the one that its maker gave: they do not always agree. And the parts of an address go together.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answers, formOf, LUC, NADIA, OMAR, ZOE } from "./_form.mjs";

const EMAIL = "nadia@example.org";
const ME = [...NADIA, `Email: ${EMAIL}`];
const DANA = ["First name: Dana", "Last name: Miller", "Address: 480 Oak Avenue, Burlington, VT 05401", "Phone: 802-555-0133"];
const HOME = "8 Pine Road, Lévis, QC G6V 2B3";
const BIRTH = "3 May 1980";
const each = (files, cases) => {
  for (const [lines, wanted] of cases) assert.deepEqual(answers(formOf(...lines), files), wanted, lines.map((line) => [line].flat()[0]).join(" / "));
};

describe("the maker of the form says more than the page", () => {
  const how = "Write the date as a 2-digit day, 2-digit month and 4-digit year. Ex. 31/12/2020.";
  it("an example of a date names nobody", () => {
    each([...ME, ...LUC], [
      [["# Part 4", ["7. Date of birth", { also: `Your household. 7. Enter Spouse's Date of Birth. ${how}` }]], ["9 July 1979"]],
      [["# Part 4", ["7. Date of birth", { also: `Your boat. 7. Enter Your Date of Birth. ${how}` }]], [BIRTH]],
      [["# Votre famille", ["Date de naissance", { also: "Date de naissance du conjoint. Par exemple 31/12/2020" }]], ["9 July 1979"]],
    ]);
    // « Ex », of one that was: still said of someone.
    each([...ME, ...LUC], [[["# Part 4", ["Phone", { also: "Ex-husband. Phone" }]], [null]]]);
  });

  it("copied from the part on the writer, under a printed heading on others", () => {
    const copied = (label, rest = "") => [label, { also: `Part 1. Information About You. 9. ${rest}${label}` }];
    for (const title of ["Part 2. Information about relatives who live on the boat", "Information about your child's guardian", "Renseignements sur les personnes à charge"]) {
      each(ME, [[[`# ${title}`, copied("Date of birth"), copied("Name"), copied("Phone", "Enter the Date You Joined. ")], [null, null, null]]]);
    }
    each(ME, [
      [["# Information about the boat trip", copied("Date of birth"), copied("Phone")], [BIRTH, "418 555-0123"]],
      // The end of a sentence, and no heading.
      [["# information about the sponsor of the regatta. See page 3", copied("Date of birth")], [BIRTH]],
      [["# About you", copied("Date of birth")], [BIRTH]],
    ]);
  });

  it("printed in another column, in the part of someone who signs", () => {
    const blank = { also: "Part 6. Interpreter's Declaration. I speak French and. Enter Second Language." };
    each(ME, [
      [["# Interpreter's Declaration", ["Applicant's email (if any)", blank], ["Applicant's phone", blank]], [null, null]],
      [["# Interpreter's Declaration", ["Applicant's name", { also: "Part 6. Interpreter's Declaration. I translated for. Enter Applicant's Name." }]], ["Nadia Fortin"]],
      [["# Applicant's Declaration", ["Applicant's email (if any)", { also: "Part 5. Applicant's Declaration. Enter Email." }]], [EMAIL]],
    ]);
  });

  it("that the applicant is meant, on a page that says « Email » twice", () => {
    const longer = { also: "Please write the applicant's email here" };
    each(ME, [
      [["# Applicant details", ["Email", longer], "# The club", "Email"], [EMAIL, null]],
      [["# Business liabilities", ["Email", longer]], [EMAIL]],
      [["# Applicant details", "Please write the applicant's email here"], [EMAIL]],
      [["# Coordonnées", "Inscrivez votre courriel ci-dessous"], [EMAIL]],
      [["# Captain", ["Email", { also: "Please write the captain's email here" }]], [null]],
      // Of another question: « Applicant's signature », beside the name of a relative.
      [["# Relative's full name", ["Family name", { also: "Applicant's Relationship to the Relative. Enter Family Name." }]], [null]],
      [["# Examining physician's details", ["Family name", { also: "Applicant's File Number. Enter Family Name." }]], [null]],
    ]);
  });

  it("a whole name, over a box for the family name", () => {
    each(["Prénom : Léa", "Nom de famille : Gagnon"], [
      [["# Requérant", ["Prénom, nom", { also: "Nom" }], "Prénom"], ["Gagnon", "Léa"]],
      [["# Requérant", ["Prénom, nom", { also: "Prénom et nom" }]], ["Léa Gagnon"]],
    ]);
  });
});

describe("the applicant", () => {
  const over = "Part 1. Information about the applicant and the deceased (to be filled in by the applicant only)";
  it("named by the closest heading, under one that also names another", () => {
    const line = { near: ["B. Information about the applicant"] };
    each(ME, [
      [[`# ${over}`, ["Date of birth", line], ["Phone", line], ["Street address", line]], [BIRTH, "418 555-0123", HOME]],
      [[`# ${over}`, ["Date of birth", { near: ["C. Information about the deceased", "B. Information about the applicant"] }]], [null]],
      [["# The request", ["Date of birth", { near: ["Applicant 2"] }], ["Phone", { near: ["Taxpayer #2"] }]], [null, null]],
      // The owner is named, and is not meant.
      [["# La demande", ["Téléphone", { near: ["Requérant (si différent du propriétaire, joindre une procuration)"] }]], ["418 555-0123"]],
    ]);
  });

  it("is who writes, on a form that also asks about the taxpayer or the club", () => {
    each(ME, [
      [["# 1. Taxpayer information", "Phone", "# 2. Applicant information", "Phone"], [null, "418 555-0123"]],
      [["# Applicant", "Phone", "# Worksheet", "Phone"], ["418 555-0123", null]],
      [["# Applicant", "Phone", "# Petitioner", "Phone"], [null, null]],
      [["# Owner or applicant", "Name"], ["Nadia Fortin"]],
      [["# Identification du propriétaire ou du requérant", "Nom", "Téléphone"], ["Nadia Fortin", "418 555-0123"]],
      [["# Identification du propriétaire", "Nom"], [null]],
      [["# Identification de la personne qui formule la demande", "Nom"], ["Nadia Fortin"]],
      [["# Identification de la personne qui garde la clé", "Nom"], [null]],
    ]);
  });

  it("is not the one they are married to", () => {
    each([...ME, ...LUC], [
      [["# Your current marriage", "Family name", "Date of birth", "Applicant's name"], ["Baril", "9 July 1979", "Nadia Fortin"]],
      [["# Marriage licence", "Name", "Date of birth"], ["Nadia Fortin", BIRTH]],
    ]);
    each(ME, [[["# Your current marriage", "Family name", "Date of birth"], [null, null]]]);
  });
});

describe("an address", () => {
  const PARTS = ["Street number and name", "City or town", "State", "Postal code"];
  const FILLED = ["8 Pine Road", "Lévis", "QC", "G6V 2B3"];
  const with_ = (more) => PARTS.map((label) => [label, typeof more === "function" ? more(label) : more]);
  const NONE = [null, null, null, null];

  it("of another time is not the one of today", () => {
    for (const line of ["Give the address where you lived on 5 May 1988", "Canadian address where you were living when the war ended", "Your address in June 2001", "Adresse où vous habitiez le 5 mai 1988"]) {
      each(ME, [[[`# ${line}`, ...PARTS], NONE], [["# Part 3", ...with_({ near: ["Number", "Apt", line] })], NONE], [["# Part 3", ...with_((label) => ({ also: `Part 3. 5. ${line}. ${label}` }))], NONE]]);
    }
    for (const line of ["Address where you have lived since 2019", "Address where you live", "Adresse où vous habitez", "Adresse où vous avez habité depuis 2019"]) each(ME, [[[`# ${line}`, ...PARTS], FILLED]]);
    // « Previous » said of a paper, of a name or of a marriage, higher on the page.
    for (const line of ["Previous boat permit", "maiden name, and names from previous marriages. Provide", "Have you sailed in the past 10 years?"]) {
      each(ME, [[["# Part 1. Information About You", ...with_((label) => ({ near: ["3. Physical Address", line], also: `Part 1. Information About You. 3. Physical Address. ${label}` }))], FILLED]]);
    }
    each(ME, [[["# Part 1. Information About You", ...with_({ near: ["Previous residence"], also: "Part 1. Information About You. Your street" })], NONE]]);
    each(ME, [[["# Place previous marriage ended", ["City or town", { also: "Information About You. City or town" }]], [null]]]);
  });

  it("goes in whole, or not at all", () => {
    const other = ["# Where the boat was bought", "City or town", "State", "# The dock", "City or town", "State", "Postal code"];
    const nothing = other.filter((line) => !line.startsWith("# ")).map(() => null);
    each(ME, [
      // Theirs, in so many words; and one that may be of anything.
      [["# Section 2", `Your ${PARTS[0].toLowerCase()}`, ...PARTS.slice(1), "# Section 5", ...PARTS], [...FILLED, ...NONE]],
      // Asked again for a dock: only the town and its state, of which nobody knows whose they are.
      [["# Current mailing address or safe address (if applicable)", ...PARTS, ...other], [...FILLED, ...nothing]],
      [["# Section 2", ...PARTS, "# Section 5", ...PARTS], [...NONE, ...NONE]],
      [["# Home address (house or apartment)", "Residence address", ...PARTS.slice(1), ...other], [...FILLED, ...nothing]],
      [["# Boat", ...other.slice(1)], [null, null, null, null, null]],
    ]);
    // « ZIP code » stands under the title of the next column, and « Street » under a line on someone else.
    const mine = (label, line, more) => [`Part 1. Information About You. Your Mailing Address. 8. ${line}. Enter ${label}.`, more];
    each([...ME, ...LUC], [
      [
        ["# Your Mailing Address (see page 2)", mine("Street number and name", "B", { near: ["If the request is about your spouse, see"] }), mine("City", "D"), mine("State", "E"), mine("Postal code", "H"), "# Your full name", mine("ZIP code", "F"), ...other],
        [...FILLED, "G6V 2B3", ...nothing],
      ],
    ]);
    // Read one column after the other: « State » stands beside the town, after the phone.
    const at = (label, x, y) => [label, { box: [x, y, 0.2, 0.02] }];
    const columns = [at("Street number and name", 0.1, 0.2), at("City or town", 0.1, 0.25), at("Phone", 0.1, 0.3), at("Employer number", 0.5, 0.2), at("State", 0.5, 0.25), at("Postal code", 0.7, 0.25)];
    each(ME, [[["# Applicant", ...columns, ...other], ["8 Pine Road", "Lévis", "418 555-0123", null, "QC", "G6V 2B3", ...nothing]]]);
  });

  it("whose maker spells the letters, or numbers its lines", () => {
    each(DANA, [
      [["# Page 1", ["Your address (street, city, state, Z I P code)", { near: ["Previous permit"] }]], ["480 Oak Avenue, Burlington, VT 05401"]],
      [["# Page 1", "Street number and name", "City", "State", "Enter 5-digit Z I P Code"], ["480 Oak Avenue", "Burlington", "VT", "05401"]],
      [["# Page 1", "Street address", "City or post office", "State", "ZIP code", "Phone"], ["480 Oak Avenue", "Burlington", "VT", "05401", "802-555-0133"]],
      [["# Position", "Department of the position", "Street address", "City"], [null, "480 Oak Avenue", "Burlington"]],
      // The town has a line of its own, under another title.
      [["# Taxpayer", "7. Taxpayer's street address (use more lines if needed)", "# Town of the taxpayer", "8. City", "9. State"], ["480 Oak Avenue", "Burlington", "VT"]],
      [["# Taxpayer", "7. Taxpayer's address (use more lines if needed)"], ["480 Oak Avenue, Burlington, VT 05401"]],
    ]);
  });
});

it("the child of the files, and not the writer, where the printed heading says so", () => {
  each([...ME, ...ZOE, ...OMAR], [
    [["# Information about your child", ["Date of birth", { also: "Part 1. Information About You. Date of Birth" }]], ["14 June 2017"]],
    [["# Information about the father", ["Phone", { also: "Part 1. Information About You. Phone" }]], ["418 555-0166"]],
  ]);
});
