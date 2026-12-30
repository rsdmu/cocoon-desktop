// An address goes into a form whole, to the person it is asked of, or not at all.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answers, formOf, left, LUC } from "./_form.mjs";

const US = ["First name: Nadia", "Last name: Fortin", "Address: 8 Pine Road, Albany, NY 12207", "Phone: 518 555-0123"];
const CA = ["First name: Nadia", "Last name: Fortin", "Address: 8 Pine Road, Lévis, QC G6V 2B3", "Phone: 418 555-0123"];

/** Where the four parts stand on the page: one under the other, the town under the street, all on one line. */
const LAYOUTS = {
  column: [[0.1, 0.3, 0.5, 0.02], [0.1, 0.34, 0.5, 0.02], [0.1, 0.38, 0.2, 0.02], [0.1, 0.42, 0.2, 0.02]],
  "two lines": [[0.1, 0.3, 0.8, 0.02], [0.1, 0.34, 0.4, 0.02], [0.52, 0.34, 0.1, 0.02], [0.64, 0.34, 0.2, 0.02]],
  "one line": [[0.1, 0.3, 0.4, 0.02], [0.52, 0.3, 0.2, 0.02], [0.74, 0.3, 0.06, 0.02], [0.82, 0.3, 0.12, 0.02]],
};
const LABELS = [
  ["Street address", "City", "State", "ZIP Code"],
  ["Mailing address", "City or town", "State", "ZIP code"],
  ["2.a. Street Number and Name", "2.c. City or Town", "2.e. State", "2.f. ZIP Code"],
  ["Address", "City", "Province", "Postal code"],
  ["Adresse", "Ville", "Province", "Code postal"],
];
const address = (labels, layout) => labels.map((label, i) => [label, { box: LAYOUTS[layout][i] }]);
const whole = (got) => got.every(Boolean) || got.every((one) => one === null);

describe("the parts of one address", () => {
  const titles = ["# Mailing address", "# Requestor's Mailing Address", "# Request for Appeal of a decision", "# Contact information", "# Section 2. Where you live", "# Adresse du requérant", "# Interpreter's address", "# School", "# Address (for use by U.S. citizens)", "# Information about the property"];
  for (const title of titles) {
    it(`under « ${title.slice(2)} » are filled together, or left together`, () => {
      for (const labels of LABELS) for (const layout of Object.keys(LAYOUTS)) for (const me of [US, CA]) {
        const got = answers(formOf(title, "Name", ...address(labels, layout), "Telephone"), me).slice(1, 5);
        assert.ok(whole(got), `${title}, ${labels[0]}, ${layout}: ${JSON.stringify(got)}`);
      }
    });
  }
  it("of the writer are there, whatever the title is called", () => {
    for (const title of ["# Request for Appeal of a decision", "# Requestor's Mailing Address", "# Mailing address"]) {
      assert.deepEqual(answers(formOf(title, ...address(LABELS[0], "two lines")), US), ["8 Pine Road", "Albany", "NY", "12207"], title);
    }
  });
  it("stay when the street stands in the other of its two boxes", () => {
    for (const [name, me, ...boxes] of [
      ["the unit and the street on one line", CA, ["Address", 0.09, 0.3, 0.1], ["Address", 0.2, 0.3, 0.3], ["City", 0.52, 0.3, 0.18], ["Province", 0.72, 0.3, 0.08], ["Postal Code", 0.82, 0.3, 0.12]],
      ["the floor on a line of its own, further right", US, ["Street Number and Name", 0.21, 0.3, 0.6], ["Apartment, Suite or Floor Number", 0.3, 0.33, 0.3], ["City", 0.21, 0.36, 0.3], ["State", 0.55, 0.36, 0.08], ["ZIP Code", 0.7, 0.36, 0.12]],
      ["two lines, and the first starts further right", US, ["Current address", 0.19, 0.3, 0.7], ["Current address", 0.07, 0.33, 0.5], ["ZIP code", 0.7, 0.33, 0.15]],
    ]) {
      const got = answers(formOf("# About you", "Name", ...boxes.map(([label, x, y, width]) => [label, { box: [x, y, width, 0.02] }]), "Telephone"), me).slice(1, 1 + boxes.length);
      const parts = me === US ? { City: "Albany", State: "NY", "ZIP Code": "12207", "ZIP code": "12207" } : { City: "Lévis", Province: "QC", "Postal Code": "G6V 2B3" };
      for (const [i, [label]] of boxes.entries()) if (parts[label]) assert.equal(got[i], parts[label], `${name}: ${JSON.stringify(got)}`);
      assert.ok(got.some((one) => one?.startsWith("8 Pine")), name);
    }
  });
  it("hold a code once: a U.S. one in « ZIP Code », a Canadian one in « Postal Code »", () => {
    for (const [me, zip, postal] of [[US, "12207", null], [CA, null, "G6V 2B3"]]) {
      const got = answers(formOf("# Mailing address", ["Street Number and Name", { box: [0.1, 0.3, 0.5, 0.02] }], ["City", { box: [0.1, 0.35, 0.3, 0.02] }], "# Mailing address, continued", ["ZIP Code", { box: [0.6, 0.35, 0.2, 0.02] }], ["Postal Code", { box: [0.6, 0.4, 0.2, 0.02] }]), me);
      assert.deepEqual(got.slice(2), [zip, postal], JSON.stringify(got));
    }
  });
  it("hold a code and a province once, however far the second ones stand, unless they have a street of their own", () => {
    const at = (x, y) => ({ box: [x, y, 0.2, 0.02] });
    const first = [["Street", at(0.1, 0.2)], ["City", at(0.4, 0.2)], ["State", at(0.62, 0.2)], ["ZIP Code", at(0.76, 0.2)]];
    const second = [["Province", at(0.1, 0.45)], ["Postal Code", at(0.4, 0.45)]];
    assert.deepEqual(answers(formOf("# Contact information", ...first, "# Personal information", ...second), US), ["8 Pine Road", "Albany", "NY", "12207", null, null]);
    assert.deepEqual(answers(formOf("# Contact information", ...first, "# Personal information", ...second), CA).slice(2), [null, null, "QC", "G6V 2B3"]);
    const own = [["Street", at(0.1, 0.4)], ["City", at(0.4, 0.4)], ...second];
    assert.deepEqual(answers(formOf("# Home address", ...first, "# Mailing address", ...own), US).slice(4), ["8 Pine Road", "Albany", "NY", "12207"]);
    // A second line that stays empty is no other street.
    const two = [["Address", at(0.1, 0.2)], ["Address", at(0.1, 0.23)], ["ZIP Code", at(0.76, 0.2)], ["City", at(0.1, 0.26)], ["Postal Code", at(0.4, 0.26)]];
    assert.deepEqual(answers(formOf("# Contact information", ...two), US), ["8 Pine Road", null, "12207", "Albany", null]);
    const empty = [["Address", at(0.1, 0.2)], ["City", at(0.1, 0.2)], ["State", at(0.6, 0.23)], ["ZIP Code", at(0.76, 0.23)], ["Street address", at(0.1, 0.28)]];
    assert.deepEqual(answers(formOf("# Home address", ["Name", at(0.1, 0.1)], "# Contact information", empty[0], "# Home address", empty[1], "# Contact information", ...empty.slice(2), "# Home address", ["City", at(0.4, 0.28)], ["Province", at(0.1, 0.32)], ["Postal Code", at(0.4, 0.32)]), US).slice(3), ["NY", "12207", null, null, null, null]);
    // Of someone else, or on another page: another question.
    const ofLuc = [...LUC, "Address: 8 Pine Road, Albany, NY 12207"];
    assert.equal(answers(formOf("# About you", ...first, "# Your spouse", ...second), [...US, ...ofLuc])[5], "12207");
    assert.equal(answers(formOf("# About you", ...first, "# Personal information", ...second.map(([label, more]) => [label, { ...more, page: 2 }])), US)[5], "12207");
  });
  it("« ZIP + 4 » asks for a code", () => {
    for (const label of ["ZIP + 4", "ZIP Code + 4", "Zip+4 code"]) assert.deepEqual(answers(formOf("# Mailing address", "Street", "City", "State", label), US), ["8 Pine Road", "Albany", "NY", "12207"], label);
  });
  it("the street goes in the wide box, not in the narrow one before it", () => {
    const at = (x, width, more = {}) => ({ box: [x, 0.3, width, 0.02], ...more });
    const town = [["City", at(0.6, 0.15)], ["Province", at(0.76, 0.06)], ["Postal Code", at(0.83, 0.1)]];
    const given = (one, other) => answers(formOf("# Boat card", "Name", one, other, ...town), CA).slice(1);
    for (const [one, other] of [["Address", ""], ["Address", "Address"], ["Address", "Street"], ["Adresse", "Rue"]]) assert.deepEqual(given([one, at(0.09, 0.1)], [other, at(0.2, 0.38)]), [null, "8 Pine Road", "Lévis", "QC", "G6V 2B3"], `${one}, ${other}`);
    const short = [["Address", at(0.09, 0.06, { most: 5 })], ["", at(0.16, 0.42)]];
    assert.deepEqual(given(...short).slice(0, 2), [null, "8 Pine Road"]);
    // It was answered: nothing says that « Address » is empty, nor that the street is too long.
    assert.deepEqual([left(formOf("Name", ...short), CA), left(formOf("Name", ["Address", at(0.09, 0.1)], ["", at(0.2, 0.38)]), CA)], [[], []]);
    // A box of its own, one as wide, one further on, one to tick, or one that takes less: the street stays.
    for (const [label, box] of [["Buzzer code", at(0.2, 0.38)], ["", at(0.2, 0.14)], ["", at(0.3, 0.28)], ["", { ...at(0.2, 0.38), type: "check" }], ["", at(0.2, 0.38, { most: 4 })], ["", { box: [0.2, 0.34, 0.38, 0.02] }]]) assert.match(given(["Address", at(0.09, 0.1)], [label, box])[0] ?? "", /^8 Pine Road/, `${label} ${JSON.stringify(box)}`);
    // Beside someone else's street, all of the address is asked in it: it shows in a wide box, and is told to be too long for a narrow one.
    const theirs = (width) => [["Address", at(0.09, width)], ["Emergency contact's street", at(0.5, 0.38)]];
    assert.match(answers(formOf("Name", ...theirs(0.4)), CA)[1], /^8 Pine Road, Lévis/);
    assert.deepEqual([answers(formOf("Name", ...theirs(0.067)), CA)[1], left(formOf("Name", ...theirs(0.067)), CA).includes("f1")], [null, true]);
  });
  it("are of whoever asks, by any name", () => {
    for (const title of ["# Appellant", "# Requestor", "# Requester’s information", "# Appelante"]) assert.deepEqual(answers(formOf(title, "Name", "Street address", "City"), US), ["Nadia Fortin", "8 Pine Road", "Albany"], title);
  });
  it("find their street on the first of two lines", () => {
    const form = formOf("# Your address", ["Current address", { box: [0.1, 0.3, 0.5, 0.02] }], ["Enter street number and name", { box: [0.1, 0.34, 0.5, 0.02] }], ["City", { box: [0.1, 0.38, 0.2, 0.02] }], ["State", { box: [0.32, 0.38, 0.1, 0.02] }]);
    const got = answers(form, US);
    assert.deepEqual([got[0], got[2], got[3]], ["8 Pine Road", "Albany", "NY"]);
  });
  it("stay on the first row of a list of addresses", () => {
    const row = (y) => [["Street address", { box: [0.1, y, 0.4, 0.02] }], ["City", { box: [0.52, y, 0.2, 0.02] }], ["State", { box: [0.74, y, 0.06, 0.02] }]];
    assert.deepEqual(answers(formOf("# Your address and those of before", ...row(0.3), ...row(0.33), ...row(0.36)), US), ["8 Pine Road", "Albany", "NY", null, null, null, null, null, null]);
  });
  it("go to « State » or to « Province », not to both", () => {
    const form = formOf("# Mailing address", ...address(LABELS[0], "two lines"), ["Province", { box: [0.1, 0.38, 0.2, 0.02] }], ["Postal Code", { box: [0.35, 0.38, 0.2, 0.02] }]);
    assert.deepEqual(answers(form, US), ["8 Pine Road", "Albany", "NY", "12207", null, null]);
    assert.deepEqual(answers(form, CA), ["8 Pine Road", "Lévis", null, null, "QC", "G6V 2B3"]);
    // « Apt. » ends the line of the street, and « ZIP Code » stands under it, past the end of the street.
    const wide = formOf("# Mailing address", ["Street number and name", { box: [0.1, 0.3, 0.5, 0.02] }], ["City", { box: [0.1, 0.35, 0.5, 0.02] }], ["State", { box: [0.62, 0.35, 0.08, 0.02] }], ["ZIP Code", { box: [0.74, 0.35, 0.2, 0.02] }], ["Province", { box: [0.1, 0.4, 0.28, 0.02] }], ["Postal Code", { box: [0.4, 0.4, 0.17, 0.02] }]);
    assert.deepEqual(answers(wide, US), ["8 Pine Road", "Albany", "NY", "12207", null, null]);
    assert.deepEqual(answers(wide, CA), ["8 Pine Road", "Lévis", null, null, "QC", "G6V 2B3"]);
  });
});

describe("whose address it is", () => {
  const second = (...lines) => answers(formOf("# Part 1. Information about you", "Name", "# Part 3. Other information", ...lines), US).slice(1);
  it("a question speaks of someone: « where did the immigrant live? »", () => {
    for (const lines of [
      ["Where did the immigrant live in the United States? 3. A. Enter Street Number and Name", "Where did the immigrant live in the United States? 3. B. Enter City or Town", "3. C. State", "3. D. ZIP Code"],
      ["Where does the interpreter work? Street address", "Where does the interpreter work? City"],
      ["Où habite l’interprète ? Adresse", "Où habite l’interprète ? Ville"],
      ["Où l’enfant a-t-il habité ? Adresse", "Où l’enfant a-t-il habité ? Ville"],
    ]) assert.ok(second(...lines).every((one) => one === null), lines[0]);
  });
  it("or of the one who writes", () => {
    for (const [street, city] of [["Where do you live? Street address", "Where do you live? City"], ["Where does the applicant live? Street address", "Where does the applicant live? City"], ["Où habitez-vous ? Adresse", "Où habitez-vous ? Ville"]]) {
      assert.deepEqual(answers(formOf("# About you", "Name", street, city), US).slice(1), ["8 Pine Road", "Albany"], street);
    }
  });
  it("« your address » stays yours over the lines of a preparer, and is the preparer's among them", () => {
    const at = (y) => ({ box: [0.1, y, 0.5, 0.02] });
    const near = { near: ["Paid Preparer Use Only"] };
    const yours = "Your address (street, city, state, Z I P code).";
    const theirs = [["Preparer's name", at(0.8)], ["Preparer's address (street, city, state, Z I P code).", at(0.84)]];
    assert.deepEqual(answers(formOf("# Claim", ["Your name", at(0.1)], [yours, { ...at(0.14), ...near }], "# Paid Preparer Use Only", ...theirs), US), ["Nadia Fortin", "8 Pine Road, Albany, NY 12207", null, null]);
    for (const title of ["# Preparer's Contact Information", "# Paid Preparer Use Only", "# Interpreter's Contact Information", "# Person who prepared this form, if not you"]) {
      assert.deepEqual(answers(formOf("# Claim", ["Your name", at(0.1)], title, ["Your name", at(0.6)], [yours, at(0.64)], ["Your daytime phone", at(0.68)]), US).slice(1), [null, null, null], title);
      assert.deepEqual(answers(formOf("# Claim", ["Your name", at(0.1)], title, theirs[0], [yours, at(0.88)]), US).slice(1), [null, null], title);
    }
  });
  it("under a name that nobody knows, after the applicant's, is nobody's", () => {
    const lines = ["Name", "Amount", "Address", "City", "Province", "Postal code"];
    for (const title of ["# Funding", "# Investment", "# Financement"]) assert.ok(answers(formOf("# Applicant", "Name", "Phone", title, ...lines), CA).slice(2).every((one) => one === null), title);
    for (const title of ["# Claimant's identification", "# Personal information", "# Where the applicant lives"]) assert.equal(answers(formOf("# Request", "Name", title, ...lines), CA)[3], "8 Pine Road", title);
    // The first name of a form is the writer's, and a part without a name asks for nobody else.
    assert.equal(answers(formOf("# Print or type", ...lines, "# Declaration", "Name"), CA)[2], "8 Pine Road");
    assert.equal(answers(formOf("# Applicant", "Name", "# Delivery of the card", ...lines.slice(2)), CA)[1], null);
    assert.equal(answers(formOf("# Applicant", "Name", "# Correspondence", ...lines.slice(2)), CA)[1], "8 Pine Road");
  });
  it("« Your address » and « Applicant's address » are the writer's under any title", () => {
    assert.deepEqual(answers(formOf("# Applicant", "Name", "# Funding", "Name", "Your address", "City"), CA).slice(2), ["8 Pine Road", "Lévis"]);
    assert.deepEqual(answers(formOf("# Request", "Name", "# Funding", "Name", "Applicant's street address", "City"), CA).slice(2), ["8 Pine Road", "Lévis"]);
    assert.equal(answers(formOf("# Applicant", "Name", "# Funding", "Your name", "Address"), CA)[2], "8 Pine Road, Lévis, QC G6V 2B3");
  });
  it("« Investor address » keeps its town, and not whose phone comes after it", () => {
    assert.equal(answers(formOf("# Mooring permit", "Name", "Cottage address", "City", "Phone"), CA)[3], "418 555-0123");
    for (const label of ["Shareholder's name and address", "Dog walker address"]) assert.equal(answers(formOf("# Mooring permit", "Name", label, "Phone"), CA)[2], null, label);
    for (const label of ["Investor address", "Installer mailing address", "Cottage address"]) assert.deepEqual(answers(formOf("# Mooring permit", "Name", label, "City", "Province"), CA), ["Nadia Fortin", null, null, null], label);
    for (const label of ["Mailing address", "Street address", "Member address", "Present Physical Address"]) assert.deepEqual(answers(formOf("# Mooring permit", "Name", label, "City", "Province"), CA).slice(2), ["Lévis", "QC"], label);
  });
  it("the first line of the preparer's own part is theirs, when only the box beside it says so", () => {
    const at = (x, y) => ({ box: [x, y, 0.3, 0.02] });
    const page = formOf("# Part 5. Signature", ["Print your full name", at(0.4, 0.4)], "# Part 6. Preparer's information, if other than you", ["Print your full name", at(0.4, 0.6)], ["Preparer's information. Date of signature", at(0.8, 0.6)], ["Preparer's information. Telephone number", at(0.4, 0.66)]);
    assert.deepEqual([0, 1, 3].map((i) => answers(page, US)[i]), ["Nadia Fortin", null, null]);
  });
  it("a numbered list is of other people when the writer is asked elsewhere", () => {
    const rows = ["1. Name", "1. Street address", "2. Name", "2. Street address", "3. Name", "3. Street address"];
    assert.ok(answers(formOf("Your name", "Your phone", ...rows), US).slice(2).every((one) => one === null));
    // Two numbers are no list, and questions have numbers too.
    assert.equal(answers(formOf("# Application", "1. Name", "2. Street address", "# Emergency contact", "Name"), US)[1], "8 Pine Road, Albany, NY 12207");
    assert.deepEqual(answers(formOf("# Application", "1. Name", "2. Street address", "3. City", "4. Phone"), US), ["Nadia Fortin", "8 Pine Road", "Albany", "518 555-0123"]);
  });
});
