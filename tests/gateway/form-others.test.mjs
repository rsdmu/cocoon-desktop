// A form also asks about others, about places that are not the home, and about what was before: the person's own answers stay out of there, and still go where they belong.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answers, formOf, LUC, NADIA, OMAR, ZOE } from "./_form.mjs";

const LISE = ["# Mother", "First name: Lise", "Last name: Roy", "Phone: 418 555-0111"];
const LEA = ["Prénom : Léa", "Nom de famille : Gagnon", "Date de naissance : 3 mai 1980", "Adresse : 8, rue des Pins, Lévis (Québec) G6V 2B3", "Téléphone : 418 555-0123"];
const DANA = ["First name: Dana", "Last name: Miller", "Address: 480 Oak Avenue, Burlington, VT 05401", "Phone: 802-555-0133"];
const HOME = "8 Pine Road, Lévis, QC G6V 2B3";

/** Each case: the lines of a form, then what each of its fields gets. */
const each = (files, cases) => {
  for (const [lines, wanted] of cases) assert.deepEqual(answers(formOf(...lines), files), wanted, lines.map((line) => [line].flat()[0]).join(" / "));
};
/** The same fields under many titles. */
const under = (files, labels, wanted, titles) => each(files, titles.map((title) => [[`# ${title}`, ...labels], wanted]));

describe("another place", () => {
  it("said by the label, or by the line just over it", () => {
    each(NADIA, [
      [["Address of the riding school. Enter town"], [null]],
      [["Where the hives are kept. Address of the field. City", "Home address. City"], [null, "Lévis"]],
      [[["City", { near: ["What country do you plan to move to?"] }], ["City", { near: ["Your present address"] }]], [null, "Lévis"]],
      [[["City", { near: ["In which town do you live?"] }], ["City", { near: ["Which town would you like to visit?"] }]], ["Lévis", null]],
      [[["Address", { near: ["Your previous residences"] }]], [null]],
      [[["Address", { near: ["Where you live today"] }]], [HOME]],
    ]);
  });

  it("before, and not today", () => {
    under(NADIA, ["Address", "City"], [null, null], ["Prior residences", "Prior permanent addresses", "Last known address", "List every address of the last five years, excluding your current address", "Anciennes adresses"]);
    under(NADIA, ["Employer", "Phone"], [null, null], ["Prior employment", "Previous job", "Dernier emploi"]);
    under(NADIA, ["Name", "Date of birth", "Address"], ["Nadia Fortin", "3 May 1980", HOME], ["Credit for prior service. Part to be completed by the employee", "Prior approval. About you", "Applicant with no prior boat", "Verification of past service. Member"]);
  });

  it("in another country: only where the files say that the person lives", () => {
    const place = ["Street number and name", "City", "Postal code"];
    under(NADIA, place, ["8 Pine Road", "Lévis", "G6V 2B3"], ["Mailing address", "Canadian mailing address", "Address in Canada"]);
    under(NADIA, place, [null, null, null], ["U.S. mailing address", "Residence in the United States", "Address outside Canada", "Foreign address"]);
    under(DANA, ["Street number and name", "City", "ZIP code"], ["480 Oak Avenue", "Burlington", "05401"], ["U.S. mailing address", "Address in the United States", "Address outside Canada"]);
    under(DANA, ["Street number and name", "City"], [null, null], ["Address outside the United States", "Address abroad"]);
    // One after the other: only one of them is theirs, and the other is no second question.
    each(NADIA, [
      [["# Your current address in Canada", "City", "# Your last address abroad", "City"], ["Lévis", null]],
      [["# Applicant", ["City", { near: ["2. Residence in Canada"] }], ["City", { near: ["3. Residence in the United States"] }]], ["Lévis", null]],
      [["# Applicant", ["City", { near: ["3. Residence in the United States"] }]], [null]],
      [["# Applicant", ["City", { near: ["if you had an address in the United States last year"] }]], ["Lévis"]],
    ]);
    each(["Address: 5 Quay Street"], [[["# U.S. mailing address", "Street address"], ["5 Quay Street"]]]);
    each(DANA, [[["City. If you have a foreign address, see page 2", "State"], ["Burlington", "VT"]]]);
  });
});

describe("others", () => {
  it("in a list: nobody that the files name", () => {
    under(NADIA, ["Name", "Date of birth", "Address"], [null, null, null], [
      "Additional household members", "Other beneficiaries", "Other material suppliers", "People living with you", "Other owners of the boat",
      "Autres membres du ménage", "Personnes autorisées à emprunter la clé", "Other volunteers", "Other players of the team",
    ]);
    each(NADIA, [
      [["# Crew", "Name. Row 1", "Phone. Row 1", "Name. Row 2", "Phone. Row 2"], [null, null, null, null]],
      [["# Crew", "Row: 2. Column: Name.", "Row: Skipper. Column: Phone."], [null, null]],
      [["# Applicant", "Name", "Phone", "# Crew", "Name. Row 1", "Phone. Row 1"], ["Nadia Fortin", "418 555-0123", null, null]],
    ]);
    each(["# Emergency contact", "Name: Rose Roy", "Phone: 418 555-0188", "Relationship: aunt"], [
      [["# Sailor", "Emergency contact", "Relationship", "Phone", "# People to call", "Emergency contact. Row 1", ["Relationship. Row 1", { also: "Relationship to the sailor" }], "Phone. Row 1"], ["Rose Roy", "aunt", "418 555-0188", null, null, null]],
    ]);
  });

  it("named by a title: a business, someone who signs, someone who was there before", () => {
    under(NADIA, ["Name", "Address", "Phone"], [null, null, null], [
      "Roof installer information", "Information about the certifying official", "Company that repaired the boat", "Points of contact", "Business liabilities", "Business that sold the boat", "Identity of the individual from whom the boat was bought",
      "Person from whom you bought the boat", "Renseignements sur l’installateur", "Part B. Continued", "Interpreter's contact information",
    ]);
    under(NADIA, ["Name", "Address", "Phone"], ["Nadia Fortin", HOME, "418 555-0123"], [
      "Information about the applicant", "Renseignements sur votre séjour", "Membership information", "Information about your boat trip", "Volunteer information", "Household information", "Information about the move",
    ]);
  });

  it("named by the line over the field, under a wider title", () => {
    const said = (line, answer) => [["# The request", ["Name", { near: [line] }], ["City", { near: [line] }]], answer];
    each(NADIA, [
      said("Riding school information", [null, null]), said("Renseignements sur l’installateur", [null, null]), said("Other advisors", [null, null]),
      said("Renseignements sur le représentant de l’organisme, du club ou de l’association", ["Nadia Fortin", "Lévis"]), said("Information about the representative of the club that is asking for the berth", ["Nadia Fortin", "Lévis"]), said("Boat information, as you know it", ["Nadia Fortin", "Lévis"]),
    ]);
  });

  it("only when they are not the one who writes", () => {
    each(NADIA, [
      [["Claimant's name (if the claimant is not the veteran)", "Phone"], [null, "418 555-0123"]],
      [["# Claimant", ["Name", { near: ["(Only if the claimant is not the veteran)"] }], ["Phone", { near: ["(Only if the claimant is not the veteran)"] }]], [null, null]],
      [["# Claimant", ["Name", { near: ["(Please print)"] }], "Phone"], ["Nadia Fortin", "418 555-0123"]],
      [["Name (if other than the one above)"], ["Nadia Fortin"]],
      [["SECTION 2: CLAIMANT (If other than the sailor). 10. Claimant's Name. Enter First Name."], [null]],
      [[["First name", { also: "SECTION 2: CLAIMANT (If other than the sailor). 10. Claimant's Name. Enter First Name." }]], [null]],
      [[["First name", { also: "SECTION 1: MEMBER (Please print). 1. Member's Name. Enter First Name." }]], ["Nadia"]],
      // Printed under the field: the title of the next part.
      [[["First name", { also: "SECTION 2: CLAIMANT (If other than the sailor)" }]], ["Nadia"]],
    ]);
  });

  it("who asks is still the writer, under the title of someone else", () => {
    each([...NADIA, ...LUC], [
      [["# Deceased", "Name", "Petitioner's name", "Petitioner's phone"], [null, "Nadia Fortin", "418 555-0123"]],
      [["# Interpreter", "Your name", "Applicant's phone"], [null, "418 555-0123"]],
      [["# Part 7. Interpreter's certification and contact", "Your phone"], [null]],
      [["# Second applicant", "Applicant's name"], [null]],
      [["# Taxpayer and spouse", "Taxpayer. Date of birth", "Spouse. Date of birth"], ["3 May 1980", "9 July 1979"]],
      // Asked on each page: the same person. Their job, under each employer, may be another one.
      [["# Request for a berth", "Applicant's name", "# Worksheet", "Applicant's name", "# The other side", "Name"], ["Nadia Fortin", "Nadia Fortin", null]],
      [["# Section 1. Volunteer's identity", "Name", "# Section 4. Volunteer information", "Name"], ["Nadia Fortin", "Nadia Fortin"]],
    ]);
    each([...NADIA, "Occupation: baker"], [[["# Employer 1", "Your occupation", "# Employer 2", "Your occupation"], [null, null]], [["# About you", "Your occupation"], ["baker"]]]);
    each([...NADIA, ...LUC], [
      [["# Your spouse", "Name", "# Section 1. Volunteer's identity", "Name", "# Section 4. Volunteer information", "Phone"], ["Luc Baril", "Nadia Fortin", "418 555-0123"]],
    ]);
  });

  it("the family and the employer of someone else are not the writer's", () => {
    const family = ["Mother's name", "Father's name", "Employer's phone"];
    each([...NADIA, "# Employer", "Phone: 418 555-0177", ...LISE, ...OMAR], [
      [["# Your spouse", ...family], [null, null, null]],
      [["# Children of your relative", "Mother's name", "Father's name"], [null, null]],
      [["# Father", "Phone", "Employer's phone"], ["418 555-0166", null]],
      [["# Child", ...family], ["Lise Roy", "Omar Haddad", "418 555-0177"]],
      [["# The family", ...family], ["Lise Roy", "Omar Haddad", "418 555-0177"]],
    ]);
  });

  it("a spouse who died is not the one of today", () => {
    under([...NADIA, ...LUC], ["Name", "Date of birth"], [null, null], ["Spouse who died", "Your late husband", "Husband who has passed away", "Conjoint qui est décédé"]);
    under([...NADIA, ...LUC], ["Name", "Date of birth"], ["Luc Baril", "9 July 1979"], ["Spouse", "Your husband (pay the late fee on page 2)", "Conjoint"]);
  });

  it("a child, said in other words", () => {
    each([...NADIA, ...ZOE], [
      [["# Personne mineure autorisée à prendre le bateau", "Prénom", "Nom", "Date de naissance"], ["Zoé", "Haddad", "14 June 2017"]],
      [["# Minors on board", "Name", "Date of birth"], ["Zoé Haddad", "14 June 2017"]],
      [["# Amounts paid", ["Child (if any)", { also: "Relationship to child, if any" }]], [null]],
      [["# Family", "Child"], ["Zoé Haddad"]],
    ]);
  });
});

describe("a title inside the part on the writer", () => {
  const maker = (part, label) => [label, { also: `Part 1. Information About You. ${part}. ${label}` }];
  it("may name someone else", () => {
    each([...NADIA, ...LUC], [
      [["# Name of Your Current Spouse", maker("Spouse", "Family Name"), maker("Spouse", "Given Name")], ["Baril", "Luc"]],
      [["# Name of Your Current Spouse", ["Family name", { also: "Part 1. Information About You. Enter Family Name." }]], ["Baril"]],
      [["# Previous address", "Your street", "Your city"], [null, null]],
      [["# Information about them", maker("Them", "Family Name")], [null]],
      [["# Name of a previous spouse", maker("Spouse", "Family Name")], [null]],
      [["# Your last address abroad", "Your city"], [null]],
      [["# Name on your boat card (if different)", maker("Card", "Family Name")], [null]],
      [["# Your full name", maker("Name", "Family Name"), maker("Name", "Given Name")], ["Fortin", "Nadia"]],
      [["# Permission given to the dentist", maker("Birth", "Date of Birth")], ["3 May 1980"]],
    ]);
  });
});

describe("a relationship", () => {
  const relation = "Relationship to second home parent/ guardian 1";
  it("gets no name, whatever part of its words stands closest", () => {
    each([...ZOE, ...LISE, ...OMAR], [
      [["# Children in the choir", "Name", "Voice", relation, relation.replace("1", "2")], ["Zoé Haddad", null, null, null]],
      [["# Children in the choir", "Name", "Voice", ["Guardian 1", { also: "Relationship to parent/ guardian 1" }]], ["Zoé Haddad", null, null]],
      [["# Enfants de la chorale", "Nom", ["Tuteur 2", { also: "Lien avec le tuteur 2" }]], ["Zoé Haddad", null]],
      [["# Children in the choir", "Name", "Guardian 1", "Guardian 2"], ["Zoé Haddad", "Lise Roy", "Omar Haddad"]],
    ]);
  });

  it("printed in the row of a list says who that row is about, and not the next ones", () => {
    const row = (say) => [["Nom et prénom", say], ["Téléphone", say]];
    each([...ZOE, ...LISE, ...OMAR], [
      [["# Personnes qui peuvent emprunter la clé", ...row({ near: ["Mère"] }), ...row({ near: ["Père"] }), ...row({}), "Lien avec l’enfant"], ["Roy Lise", "418 555-0111", "Haddad Omar", "418 555-0166", null, null, null]],
    ]);
  });
});

describe("the parts of a name", () => {
  it("asked in two boxes: neither gets the whole", () => {
    each(NADIA, [
      [["1. Member's name (First, Last)", "1. Member's name. Last Name. 18 characters max."], ["Nadia", "Fortin"]],
      [["1. Applicant's name. Enter first name", "1. Applicant's name. Enter last name"], ["Nadia", "Fortin"]],
      [["Applicant's name (First, Last)"], ["Nadia Fortin"]],
      [["Name at birth", "Maiden name", "Name"], [null, null, "Nadia Fortin"]],
      [["# Other names used", "First name", "Last name", "# About you", "First name"], [null, null, "Nadia"]],
    ]);
    each(LISE, [[["# Mother's legal name", "Family name", "# Mother's name at birth", "Family name"], ["Roy", null]]]);
  });

  it("under the name of the one who fills in the form, in French too", () => {
    const parts = ["Prénom", "Nom de famille"];
    for (const whose of ["Nom du demandeur", "Nom de la personne qui remplit cette fiche", "Nom de l’adhérent"]) {
      each(LEA, [[parts.map((part) => `${whose}. ${part}`), ["Léa", "Gagnon"]], [[`# ${whose}`, ...parts], ["Léa", "Gagnon"]]]);
    }
    each(LEA, [[parts.map((part) => `Nom de la personne dont vous voulez le dossier. ${part}`), [null, null]]]);
  });

  it("at the head of the next pages: the same as on the first one", () => {
    const head = { page: 2, box: [0.1, 0.05, 0.2, 0.02] };
    each(NADIA, [
      [["# Applicant", "Name", "# ", ["Name", head]], ["Nadia Fortin", "Nadia Fortin"]],
      [["# Boat dealer", "Name", "# ", ["Name", head]], [null, null]],
      [["# Boat dealer", "Name", "# ", ["Name", { ...head, box: [0.1, 0.5, 0.2, 0.02] }]], [null, "Nadia Fortin"]],
    ]);
  });
});

it("a date in boxes: each says how many digits it takes", () => {
  const whole = { also: "4. DATE OF BIRTH (MM/DD/YYYY)" };
  each(NADIA, [
    [[["4. Date of birth. Enter 2 digit Month.", whole], ["4. Date of birth. Enter 2 digit Day.", whole], ["4. Date of birth. Enter 4 digit Year.", whole]], ["05", "03", "1980"]],
    [["4. Date of birth. Enter 2 digit Month.", "4. Date of birth. Enter 2 digit Day.", "4. Date of birth. Enter 4 digit Year."], ["05", "03", "1980"]],
    [["4. Date of sale. Enter 2 digit Month.", "4. Date of sale. Enter 4 digit Year."], [null, null]],
  ]);
});
