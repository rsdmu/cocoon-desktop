// Whose name, town or phone a field of a real form asks for: never the wrong person's, and when in doubt nobody's.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";
import { answers, formOf, LUC, NADIA, OMAR, ZOE } from "./_form.mjs";

const { askedBy } = await load("gateway/engine/form/labels.js");
const { mayName, strangerIn } = await load("gateway/engine/form/whom.js");
const HOME = "8 Pine Road, Lévis, QC G6V 2B3";
/** Of several forms, that each field gets what is said beside it. */
const each = (files, cases) => {
  for (const [lines, wanted] of cases) assert.deepEqual(answers(formOf(...lines), files), wanted, lines.flat().map((line) => line.near ?? line).join(" | "));
};

describe("the one the form speaks to", () => {
  it("« your » is never the spouse's nor the child's, whatever the title says", () => {
    each([...NADIA, ...LUC, ...ZOE], [
      [["# What to bring for you and your spouse", "Your date of birth", "Spouse's date of birth"], ["3 May 1980", "9 July 1979"]],
      [["# If you have a spouse, fill in this part too", "Applicant's date of birth"], ["3 May 1980"]],
      [["# Your child", "Your date of birth", "Date of birth"], [null, "14 June 2017"]],
      [["# Spouse", "Date of birth", "Phone"], ["9 July 1979", "418 555-0199"]],
      [["# Did you or your spouse move this year?", "Last name"], ["Fortin"]],
      [["Your first name", "Spouse's first name", "Mailing address", "Town"], ["Nadia", "Luc", "8 Pine Road", "Lévis"]],
      [["First name", "Spouse's first name", "Phone"], ["Nadia", "Luc", "418 555-0199"]],
      [["First name", "Spouse's first name", "Town"], ["Nadia", "Luc", null]],
      [["Your first name", "Spouse's first name", "Phone"], ["Nadia", "Luc", "418 555-0199"]],
      [["Spouse's first name", "Your relationship", "Phone"], ["Luc", null, "418 555-0199"]],
      [["Dog walker", "Your town", "Phone"], [null, "Lévis", "418 555-0123"]],
    ]);
    each([...NADIA, ...OMAR], [[["# Father", "Your first name"], ["Omar"]]]);
  });

  it("« About you (the tenant of the house) » is you", () => {
    each([...NADIA, ...ZOE], [
      [["# Part 2. About you (child of a member)", "First name"], ["Nadia"]],
      [["# Renseignements sur vous (enfant d’un membre)", "Prénom"], ["Nadia"]],
      [["# About the child (a member)", "First name"], ["Zoé"]],
    ]);
  });

  it("the same part, continued, asks the same question a second time", () => {
    each(NADIA, [
      [["# About you", "Phone", "# About you (continued)", "Phone", "Town"], ["418 555-0123", null, "Lévis"]],
      [["# Vous", "Téléphone", "# Vous (suite)", "Téléphone"], ["418 555-0123", null]],
      [["# About you", "Phone", "# Contact information", "Phone"], ["418 555-0123", "418 555-0123"]],
    ]);
  });

  it("whoever asks, signs up or owes the tax fills in the form", () => {
    each(NADIA, [
      [["Name of person claiming the refund", "Address of the person making this request", "Town"], ["Nadia Fortin", "8 Pine Road", "Lévis"]],
      [["Taxpayer's first name", "Volunteer's last name", "Nom du bénévole"], ["Nadia", "Fortin", "Nadia Fortin"]],
      [["Taxpayer's middle initial", "Phone"], [null, "418 555-0123"]],
      [["Name of person paying the deposit", "Phone"], [null, null]],
    ]);
  });

  it("the form's own patient is the child when it also asks for a parent, and nobody when the files are about both", () => {
    const form = ["# Patient", "Name"];
    each([...NADIA, ...ZOE], [[form, [null]], [[...form, "# Parent", "Email"], ["Zoé Haddad", null]], [["# Person with a disability", "Name", "Date of birth", "# Patient", "Name"], ["Nadia Fortin", "3 May 1980", null]]]);
    each(NADIA, [[form, ["Nadia Fortin"]], [[...form, "# Parent", "Email"], [null, null]]]);
    each(ZOE, [[form, ["Zoé Haddad"]]]);
  });

  it("a birth date beside someone else's name is not the child's", () => {
    each(["# Parent", "Email: n@example.com", ...ZOE], [
      [["# Section 1", "Name", "Date of birth", "# Section 2", "Child's name"], [null, null, "Zoé Haddad"]],
      [["# Section 1", "Name", "# Section 2", "Child's name", "# Health", "Date of birth"], [null, "Zoé Haddad", "14 June 2017"]],
      [["# Child", "Name", "# Health", "Date of birth"], ["Zoé Haddad", "14 June 2017"]],
    ]);
  });
});

describe("the others of a form", () => {
  it("under « School » is the school, and « School » asks which one", () => {
    each([...NADIA, "School: Maple School"], [
      [["# School", "Name", "Town"], [null, null]], [["# École", "Nom", "Ville"], [null, null]],
      [["# School information", "School"], ["Maple School"]],
      [["# Company details", "Company", "Phone"], [null, null]],
    ]);
    each([...NADIA, "Company: Pine Boats"], [[["# Company details", "Company", "Phone"], ["Pine Boats", null]]]);
  });

  it("a member stays a member under the employer's title, and after the employer's name", () => {
    each([...NADIA, "Employer: Lévis Library"], [
      [["# Permission given to the employer", "Member's phone", "Phone"], ["418 555-0123", null]],
      [["Employer", "Member's phone", "Employer identification number", "Phone"], ["Lévis Library", "418 555-0123", null, null]],
      [["Employer identification number", "Phone"], [null, "418 555-0123"]], [["Employer number", "Phone"], [null, "418 555-0123"]],
      [["# Request for an employer identification number", "Name"], ["Nadia Fortin"]],
    ]);
  });

  it("whoever is paid to fill it in, and a brother, are others; a payment plan is asked by its payer", () => {
    each(NADIA, [
      [["# Paid", "Name", "Phone"], [null, null]],
      [["# Siblings", "First name"], [null]],
      [["# Third party", "Name", "Phone"], [null, null]],
      [["Sibling's first name", "Phone"], [null, null]],
      [["# Payment plan request", "Name", "Phone"], ["Nadia Fortin", "418 555-0123"]],
      [["# Formulaire d’admission au programme", "Nom"], ["Nadia Fortin"]],
      [["# Billing", "Name", "Town"], [null, null]],
      [["Translator's phone", "Phone"], [null, null]],
    ]);
  });

  it("a list of people is of nobody in particular", () => {
    const five = ["First name", "Last name", "Phone"];
    for (const title of ["List the names of everyone who lives with you", "Everyone on the boat", "Occupants", "Other occupants", "Énumérez les personnes qui habitent avec vous", "Any other adults living in the boat"]) each(NADIA, [[["# About you", "Town", `# ${title}`, ...five], ["Lévis", null, null, null]]]);
    each(NADIA, [[["# Names on the lease", ...five], ["Nadia", "Fortin", "418 555-0123"]]]);
  });

  it("a school, a company and the place of the works have a name, a town and an email of their own", () => {
    for (const title of ["School 2", "School information", "École 2", "Renseignements sur l’école", "Schools attended", "Company details", "Coordonnées de l’organisme", "Business information (continued)", "Adresse du chantier", "Location of the proposed works", "Site of the proposed works", "Emplacement des travaux", "Rental unit"]) {
      each([...NADIA, "Email: n@example.com"], [[["# About you", "Phone", `# ${title}`, "Name", "Town", "Email"], ["418 555-0123", null, null, null]]]);
    }
    each([...NADIA, "Email: n@example.com"], [[["# Contact information", "Name", "Town", "Email"], ["Nadia Fortin", "Lévis", "n@example.com"]]]);
    each([...ZOE, "School: Maple School"], [[["# Child", "School", "First name"], ["Maple School", "Zoé"]]]);
  });

  it("a title can name someone that no list knows", () => {
    for (const title of ["Chimney sweeper information", "E. Builder", "Renseignements sur l’installateur", "Roofer"]) each(NADIA, [[[`# ${title}`, "Name", "Phone"], [null, null]]]);
    for (const title of ["Volunteer information", "Volunteers", "Rider", "Letter of interest", "Order", "Renseignements du travailleur"]) assert.equal(strangerIn(title.toLowerCase()), "", title);
    each(NADIA, [
      [["# Volunteer information", "Name", "Phone"], ["Nadia Fortin", "418 555-0123"]],
      [["# Your locker", "Name"], ["Nadia Fortin"]], [["# Votre casier", "Nom"], ["Nadia Fortin"]], [["# Locker rental", "Name"], ["Nadia Fortin"]],
      [["# Couvreur certifié de la ville", "Nom"], [null]], [["# Boat ramp and dock keeper", "Name"], [null]],
    ]);
  });

  it("« other than » names those it is not about", () => {
    each([...NADIA, ...OMAR], [
      [["# Contact information (other than the father)", "First name", "Phone"], [null, null]],
      [["# Autres contacts", "Prénom"], [null]],
      [["# Out-of-town contact", "First name", "Phone"], [null, null]],
      [["# Keeper of the boat (if other than its owner)", "First name", "Town"], [null, null]],
      [["# Contact information", "First name", "Phone"], ["Nadia", "418 555-0123"]],
      [["# At the helm (if different from the rider)", "First name"], [null]],
      [["# Fill in if you are not the owner", "First name"], [null]],
      [["# Fill in if you moved and the boat is different from the old one", "First name"], ["Nadia"]],
      [["# Mailing address (if different)", "First name"], ["Nadia"]],
    ]);
  });

  it("a name with a relationship to you is a relative's", () => {
    const files = [...NADIA, "Email: n@example.com"];
    each(files, [
      [["# People in the boat", "Full name", "Date of birth", "Relationship to you", "Phone"], [null, null, null, null]],
      [["# Boat", "First name", "Last name", "Lien avec vous", "Email"], [null, null, null, null]],
      [["# Boat", "Name", "Relationship", "Email", "Name"], [null, null, null, null]],
      [["# Boat", "Name", "Email", "Relationship to the child"], ["Nadia Fortin", "n@example.com", null]],
      [["# Boat", "Your name", "Relationship", "Email"], ["Nadia Fortin", null, "n@example.com"]],
      [["# Boat", "Name", "# Guests", "Relationship to you", "Email"], ["Nadia Fortin", null, "n@example.com"]],
      [["# Boat", "First name", "First name", "Relationship to you"], ["Nadia", null, null]],
    ]);
  });

  it("the first name after « Mother's last name » is hers", () => {
    each([...NADIA, ...OMAR], [
      [["Father's last name", "First name"], ["Haddad", "Omar"]],
      [["Father's first name", "Last name", "Phone"], ["Omar", "Haddad", "418 555-0166"]],
      [["Father's phone", "First name"], ["418 555-0166", "Nadia"]],
      [["Father's last name", "Your first name"], ["Haddad", "Nadia"]],
      [["Broker's or agent's last name", "First name"], [null, null]],
    ]);
  });

  it("« Mother's maiden name » is asked of you, and the next lines are yours", () => {
    for (const label of ["Mother's maiden name", "Mother's name at birth", "Nom de jeune fille de la mère", "Nom de la mère à la naissance"]) each([...NADIA, "# Mother", "Phone: 418 555-0111"], [[[label, "Date of birth", "Phone"], [null, "3 May 1980", "418 555-0123"]]]);
    each([...NADIA, "# Mother", "Phone: 418 555-0111"], [[["Mother's name", "Phone"], [null, "418 555-0111"]]]);
  });
});

describe("what a question of no known kind does to the next lines", () => {
  it("takes them over only when it can name someone", () => {
    for (const label of ["Dog walker", "Promeneur de chiens", "Plumber's name", "Name of the club", "Session given by", "Club", "Aunt", "Gardien", "Church", "Name of authorized third party", "Église fréquentée", "Promeneur attitré", "Church attended", "Promeneur choisi"]) assert.equal(mayName(label), true, label);
    for (const label of ["P.O. box", "Taxpayer identification number", "Prefer to specify", "Enter first 5 digits", "Last 4 characters", "Order", "Nom de jeune fille", "In care of", "Middle name", "Boat colour", "How long have you lived here", "Did you ever ride with another walker", "Relationship to the owner", "Name of the city", "Country's name", "Nom de la rue", "Water meter", "Volunteer's initials", "Father, if different"]) assert.equal(mayName(label), false, label);
    each(NADIA, [
      [["P.O. box", "Water meter", "Town", "Phone"], [null, null, "Lévis", "418 555-0123"]],
      [["Dog walker", "Phone"], [null, null]],
      [["In care of", "Town"], [null, "Lévis"]],
      [["Witness to the accident", "Phone"], [null, null]],
      [["Legal name of the club (or person) for whom this number is being requested", "Phone"], [null, "418 555-0123"]],
      [["Nom de l’organisme (ou de la personne) pour lequel la demande est présentée", "Téléphone"], [null, "418 555-0123"]],
      [["Chimney sweeper (the one who came to the house in the month before the fire)", "Phone"], [null, null]],
      [["C. Permission given to a third person of your choice, in writing, for the whole season. Name of the chimney sweeper", "Phone"], [null, null]],
      [["Town", "Chimney sweeper's first day. Enter 2 digits.", "Phone"], ["Lévis", null, null]],
      [["Name of the group or person for whom this number is being asked, as written on the deed", "Phone"], [null, "418 555-0123"]],
    ]);
  });

  it("in a file, a country and a number are still one's own", () => {
    each([...NADIA.slice(0, 2), "Country of residence: Canada", "Badge number: 4412", "Phone: 418 555-0123"], [[["Name", "Phone"], ["Nadia Fortin", "418 555-0123"]]]);
    for (const line of ["Country of issue: Canada", "P.O. box: 214, station B", "Case postale : 214, succursale B", "In care of: Luc Tremblay"]) each([...NADIA.slice(0, 2), line, "Phone: 418 555-0123"], [[["Phone"], ["418 555-0123"]]]);
  });

  it("a file is read as before: what names someone may be of any kind", () => {
    each([...NADIA.slice(0, 2), "Favourite aunt nearby: Lise Roy", "Phone: 418 555-0100"], [[["Name", "Phone"], ["Nadia Fortin", null]]]);
  });

  it("an address used elsewhere keeps its town", () => {
    each(NADIA, [
      [["Address used on your last return", "Town", "Phone"], [null, null, "418 555-0123"]],
      [["Adresse au moment de l’accident", "Ville", "Téléphone"], [null, null, "418 555-0123"]],
      [["Address", "Town"], ["8 Pine Road", "Lévis"]],
    ]);
    each([...NADIA, "Mailing address: 4 Oak Road, Québec, QC G1R 2B3"], [[["# Physical address", "Town", "# Mailing address", "Town"], ["Lévis", "Québec"]]]);
    // In the files too, a mailing address may have a title of its own.
    const both = [...NADIA, "# Mailing address", "Address: 4 Oak Road, Québec, QC G1R 2B3"];
    each(both, [
      [["# Mailing address (if different from the home address)", "Address"], ["4 Oak Road, Québec, QC G1R 2B3"]],
      [["# Physical address", "Town", "# Mailing address", "Town"], ["Lévis", "Québec"]],
      [["Name", "Town"], ["Nadia Fortin", null]],
    ]);
    each([...NADIA, ...LUC, "# Mailing address", "Address: 4 Oak Road, Québec, QC G1R 2B3"], [[["Address", "Town"], ["8 Pine Road", "Lévis"]]]);
  });
});

describe("where a town is", () => {
  it("a place of admission or of the wedding is not the home", () => {
    for (const near of ["Place of admission", "Lieu du mariage", "Endroit où le bateau dort"]) each(NADIA, [[["# About you", ["Town", { near: [near] }], ["Phone", { near: [near] }]], [null, "418 555-0123"]]]);
    for (const near of ["Place of residence", "Lieu de résidence", "Place where you live"]) each(NADIA, [[["# About you", ["Town", { near: [near] }]], ["Lévis"]]]);
  });

  it("the heading of an address says which one, and not whose email comes after it", () => {
    const files = [...NADIA.slice(0, 2), "Mailing address: 8 Pine Road, Lévis, QC G6V 2B3", "Email: n@example.com"];
    const form = formOf("# Mother", ["Town", { near: ["Mailing address"] }], ["Email", { near: ["Mailing address"] }]);
    assert.deepEqual(form.map(({ part }) => part), ["Mother. Mailing address", "Mother"]);
    assert.deepEqual(answers(form, files), [null, null]);
    each(files, [[["# About you", ["Town", { near: ["Mailing address"] }], ["Email", { near: ["Mailing address"] }]], ["Lévis", "n@example.com"]]]);
  });

  it("an address « if different » waits for a second one", () => {
    const one = ["Address: 8 Pine Road"];
    each(one, [[["Address", "Mailing address (if different)"], ["8 Pine Road", null]], [["Address", "Mailing address"], ["8 Pine Road", "8 Pine Road"]]]);
    each([...one, "Mailing address: 4 Oak Road"], [[["Address", "Mailing address (if different)"], ["8 Pine Road", "4 Oak Road"]]]);
  });
});

describe("other names", () => {
  it("today's name is not written where a form asks for the others", () => {
    each(NADIA, [[["# Other names used", "First name", "Date of birth"], [null, "3 May 1980"]]]);
    for (const near of ["Other names used", "Autres noms", "Noms antérieurs"]) each(NADIA, [[["# About you", ["First name", { near: [near] }], ["Date of birth", { near: [near] }]], [null, "3 May 1980"]]]);
    each(NADIA, [[["# About you", ["First name", { near: ["Name as it is today"] }]], ["Nadia"]]]);
  });

  it("two boxes under one name get a half each", () => {
    each(NADIA, [
      [["Member's name (first, last)", "Middle initial", "Enter last name"], ["Nadia", null, "Fortin"]],
      [["Member's name (first, last)", "Phone"], ["Nadia Fortin", "418 555-0123"]],
      [["Member's name", "Last name"], ["Nadia Fortin", "Fortin"]],
      [["First name", "Name (first, last)", "Last name"], ["Nadia", "Nadia Fortin", "Fortin"]],
      [[["Member's name (first, last)", { also: "Part 1. Member. Enter the first name. 12 characters." }]], ["Nadia"]],
      [[["Member's name", { also: "Part 1. Member. Enter the last name." }]], ["Fortin"]],
    ]);
  });

  it("the order is the one that the form writes", () => {
    for (const label of ["Name (Last, First, Middle)", "Last, First, Middle initial", "Surname, given name"]) each(NADIA, [[[label], ["Fortin, Nadia"]]]);
    each(NADIA, [[["Nom(s) et prénom(s)"], ["Fortin Nadia"]], [["First, Middle, Last name"], [null]], [["Prénom et nom"], ["Nadia Fortin"]]]);
  });
});

describe("the two names that a field may have", () => {
  const field = (label, also, title = "") => formOf(...(title ? [`# ${title}`] : []), [label, { also }])[0].label;
  it("the printed one keeps the person that the other names", () => {
    assert.equal(field("9. Clinic's address. Postal code. Write the first three signs of it.", "ZIP code/Postal code"), "Clinic's address. ZIP code/Postal code");
    assert.equal(field("9. Clinic's address. Write the first three signs of it.", "Doctor's postal code"), "Doctor's postal code");
    assert.equal(field("Child Frist Name Text Field", "First name"), "First name");
    assert.equal(field("Child Last Name Text Field", "Last name"), "Last name");
    assert.equal(field("Brother 1_First name", ""), "Brother 1 First name");
    assert.equal(field("Program registration. Town. In capital letters please.", "City/Town"), "City/Town");
  });

  it("says nothing where it is the middle of a sentence", () => {
    for (const label of ["The patient (", "Le patient (", "Stay: The patient (hospice, home or another place of care from the following day on"]) assert.equal(askedBy(label)?.known ?? false, false, label);
    assert.equal(askedBy("Téléphone (").key, "phone");
    assert.equal(askedBy("Phone ((999) 999-9999)").key, "phone");
    assert.equal(askedBy("Address, if different from the child's").key, "address");
    assert.equal(askedBy("Femme").known, false);
    assert.equal(askedBy("Prénom de votre femme").role, "spouse");
  });

  it("for the use of an office is for nobody asked", () => {
    each(NADIA, [[["# For Town Hall use only", "Name"], [null]], [["# For use by all members", "Name"], ["Nadia Fortin"]]]);
  });
});
