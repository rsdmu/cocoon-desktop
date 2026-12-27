// An address goes into a form whole, to the person it is asked of, or not at all.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answers, formOf } from "./_form.mjs";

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
