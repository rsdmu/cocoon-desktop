// A field with two names, a long one by the maker of the form and a short one on the page: the long one may say whose it is, or where.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";
import { answers, formOf, NADIA, ZOE } from "./_form.mjs";

const labels = await load("gateway/engine/form/labels.js");
const { roleOf, strangerIn } = await load("gateway/engine/form/whom.js");
const HOME = "8 Pine Road, Lévis, QC G6V 2B3";
const ME = [...NADIA, "Mailing address: 8 Pine Road, Lévis, QC G6V 2B3", "Email: n@example.com"];
/** Fields under one title, each with one name or two. The page reader may give either first. */
const under = (title, ...fields) => fields.some(([, also]) => also) ? [0, 1].map((turned) => formOf(`# ${title}`, ...fields.map((two) => (two[1] ? [two[turned], { also: two[1 - turned] }] : two[0])))) : [formOf(`# ${title}`, ...fields.flat())];
const each = (files, cases) => {
  for (const [forms, wanted] of cases) for (const form of Array.isArray(forms[0]) ? forms : [forms]) assert.deepEqual(answers(form, files), wanted, form.map(({ label, part }) => `[${part}] ${label}`).join(" | "));
};

describe("the long name of a field that is printed as « Name » or « City »", () => {
  it("says of whom it is", () => {
    each(ME, [
      [under("Health", ["Enter the name of your dentist", "Name"], ["Enter your dentist's address", "Address"]), [null, null]],
      [under("Santé", ["Inscrire le nom de votre dentiste", "Nom"], ["Adresse de votre dentiste", "Adresse"]), [null, null]],
      [under("On board", ["Any other people sleeping on the boat. Line 1.", "Name"]), [null]],
      [under("Part 6", ["If you have a dentist, their name. Last name", "Last name"], ["Si vous avez un dentiste, son nom. Prénom", "Prénom"]), [null, null]],
      [under("Part 6", ["Other details. Dependents. Enter family name", "Last name"], ["Other details. Dependents. Enter family name"]), [null, null]],
      [under("The boat", ["Harbour keeper's file. Town", "Town"], ["Harbour keeper's file. Phone", "Phone"]), [null, null]],
      [under("The boat", ["Member's file. Town", "Town"], ["This person's file. Phone", "Phone"]), ["Lévis", "418 555-0123"]],
    ]);
    const files = [...ME, "# Dentist", "Name: Lise Roy", "Phone: 418 555-0142"];
    each(files, [[under("Health", ["Enter the name of your dentist", "Name"], ["Your dentist. Phone, 10 digits", "Phone"]), ["Lise Roy", "418 555-0142"]]]);
  });

  it("says where it is, when that is not the home", () => {
    each(ME, [
      [under("Part 5", ["Date and place of last landing", "City"], ["Place and date of last landing", "State"]), [null, null]],
      [under("Partie 5", ["Date et lieu du dernier accostage", "Ville"]), [null]],
      [under("Part 5", ["Sélectionnez une province", "Province"]), ["QC"]],
      [under("Homes", ["Residence two", "City"], ["Résidence 3", "Ville"], ["Second home", "Town"]), [null, null, null]],
      [under("Money", ["Former loans, if any", "Complete address"]), [null]],
      [under("Part 3", ["7. B. (2) Choose a province", "Province"]), ["QC"]],
      [formOf("# Part 3", ["7. B. (2) Choose a province", { also: "Province", near: ["Date and place of the wedding"] }]), [null]],
      [formOf("# Travel", ["Town", { near: ["Place and date of last landing"] }], ["Phone", { near: ["Place and date of last landing"] }]), [null, "418 555-0123"]],
    ]);
  });

  it("changes nothing when it speaks of the person or of the home", () => {
    each(ME, [
      [under("Part 1", ["Information about you. Town", "Town"], ["Information about you. Phone", "Phone"]), ["Lévis", "418 555-0123"]],
      [under("Partie 1", ["Renseignements sur vous. Ville", "Ville"], ["Adresse du domicile. Code postal", "Code postal"]), ["Lévis", "G6V 2B3"]],
      ...["Home address", "Place of residence", "Applicant's address", "Address of the applicant"].map((where) => [under("Part 1", [`${where}. Town`, "Town"]), ["Lévis"]]),
      [under("Part 1", ["Enter your last name", "Last name"], ["Applicant. Enter the first name", "First name"]), ["Fortin", "Nadia"]],
      [under("Part 1", ["If you moved, say so on page 2. Town", "Town"], ["Si vous avez deux téléphones, choisissez. Téléphone", "Téléphone"]), ["Lévis", "418 555-0123"]],
      [formOf("# Mailing address", ["Town", { also: "Child 3. Town" }]), ["Lévis"]],
      [under("Part 1", ["Child 3. Town", "Town"]), [null]],
      [formOf("# Mailing address", ["Town", { also: "Dentist's address. Town" }]), [null]],
      // What the shorter name says of the person is enough.
      ...["Your town", "Member's town", "Town, from section 1"].map((town) => [[town, "Enter the town"].map((also) => formOf("# Health", [town, { also: `The dentist. ${also}` }])), ["Lévis"]]),
      ...["Information about you. Enter the town", "The dentist. Information about you. Enter the town"].map((also) => [formOf("# Permission given to the dentist", ["Town", { also }]), ["Lévis"]]),
      [formOf("# Permission given to the dentist", "Information about you. Last name"), ["Fortin"]],
      [formOf("# Health", ["Town", { also: "The dentist. Member's file. Enter the town" }]), ["Lévis"]],
      [formOf("# Health", ["Town", { also: "Do not write the town of your dentist. Town" }]), ["Lévis"]],
      [formOf("# Health", ["Town", { also: "Write the town where you live now and not the one where your dentist or your doctor has an office. Town" }]), ["Lévis"]],
      ...["owner", "skipper"].map((one) => [formOf("# The dentist", ["Town", { near: [`Information about you, the ${one}`] }]), ["Lévis"]]),
      ...["If yes, give the name of the harbour pilot", "Volunteer plumber's file"].map((about) => [formOf("# Part 2", ["Town", { also: `${about}. Enter the town` }]), [null]]),
    ]);
  });

  it("may name one person, then another « if »: the first one", () => {
    const form = under("Part 4", ["Your spouse. If you signed up as a child, your teacher. First name", "First name"]);
    each([...ME, "# Spouse", "First name: Luc"], [[form[1], ["Luc"]]]);
  });

  it("is not said twice", () => {
    const label = (title, long, short) => under(title, [short, long])[0][0].label;
    assert.equal(label("Work", "Employer name.", "Name of employer"), "Name of employer");
    assert.equal(label("Health", "Your dentist's file. Enter the town", "Town"), "Your dentist's file. Town");
    assert.equal(label("Health", "Your dentist's file. 12. Enter the town", "12. Town"), "Your dentist's file. 12. Town");
    assert.equal(label("Health", "Mother's file. Your dentist's file. Enter the town", "Town"), "Your dentist's file. Town", "the closest one");
    assert.equal(label("Health", "Your dentist's address (if different). Enter the town", "Town"), "Your dentist's address (if different). Town");
    assert.equal(label("Health", "Your dentist's address (in capitals). Enter the town", "Town"), "Your dentist's address. Town");
    assert.equal(label("Health", "Is there a dentist on board? Enter the name", "Name"), "Is there a dentist on board. Name");
    assert.equal(label("Travel", "Place of last landing. Enter your phone", "Phone"), "Phone", "a phone has no place");
    assert.equal(label("Travel", "Other names used. Enter your phone", "Phone"), "Phone");
    assert.equal(label("Travel", "Other names used. Enter your last name", "Last name"), "Other names used. Last name");
    assert.equal(label("Part 2. About you (skipper)", "Part 2. About you (skipper). Skipper's address. Enter the town.", "Town"), "Town");
  });

  it("« About you (the skipper) »: what is the skipper's is yours", () => {
    const form = (role) => formOf("# Part 2. About you (sponsor) (continued)", [`${role}'s address. Enter the town.`, { also: "Town", near: [`${role}'s address`] }], `Part 2. About you (sponsor). ${role}'s address. Enter the country.`);
    each([...ME, "Country: Canada"], [[form("Sponsor"), ["Lévis", "Canada"]], [form("Dentist"), [null, null]]]);
    each([...ME, "Country: Canada"], [[["parent", "locataire"].map((one) => formOf(`# Renseignements sur vous (${one})`, [`Adresse du ${one}. Ville`, { also: "Ville" }])), ["Lévis"]]]);
  });
});

describe("a title that is about someone or somewhere else", () => {
  it("names a person in more ways than one", () => {
    for (const title of ["Other information about the immigrant", "Merchant", "Renseignements sur l’exploitant"]) each(ME, [[under(title, ["Last name"], ["Date of birth"], ["Phone"]), [null, null, null]]]);
    for (const title of ["Applicant", "Claimant's information", "Renseignements sur le requérant", "Participant", "Renseignements concernant la demande", "Important", "Boat grant", "Étudiant"]) assert.equal(strangerIn(title.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")), "", title);
    each(ME, [[under("Renseignements concernant la demande", ["Nom"], ["Téléphone"]), ["Nadia Fortin", "418 555-0123"]]]);
    each(ME, [[under("Restaurant", ["Address"], ["Phone"]), [null, null]]]);
  });

  it("« if other than the claimant » is someone else, with a town of their own", () => {
    each(ME, [
      [under("Who claims (if other than the member)", ["First name"], ["Town"]), [null, null]],
      [under("Déclarant (si autre que le membre)", ["Prénom"], ["Ville"]), [null, null]],
      [formOf("# Member", "Town", "# Who claims (if other than the member)", "Town"), ["Lévis", null]],
    ]);
    const town = { key: "city", known: true, role: "" };
    assert.deepEqual(["Mailing address (if other than above)", "Address (if other than the applicant's address)", "Who claims (if other than the applicant)"].map((title) => labels.under(town, title).role), ["", "", "someone else"]);
  });

  it("is over the address of a thing, or of an office", () => {
    for (const title of ["Adresse du lieu d’amarrage", "Address of the boat ramp", "Adresse de l’entrepôt"]) each(ME, [[under(title, ["Address"], ["Town"], ["Postal code"]), [null, null, null]]]);
    for (const title of ["Adresse du domicile", "Address of the applicant", "Adresse de votre résidence", "Address of record", "Adresse de correspondance", "Adresse complète"]) assert.equal(labels.isElsewhere(title), false, title);
    each(ME, [[under("Adresse du domicile", ["Adresse"], ["Ville"]), ["8 Pine Road", "Lévis"]], [under("Address of the applicant", ["Address"], ["Town"]), ["8 Pine Road", "Lévis"]]]);
    for (const title of ["Informations pratiques", "Pour nous joindre", "Contact us"]) each(ME, [[under(title, ["Adresse"], ["Ville"], ["Téléphone"]), [null, null, null]]]);
    each(ME, [[under("Contact information", ["Phone"]), ["418 555-0123"]], [under("Pour vous joindre", ["Téléphone"]), ["418 555-0123"]]]);
  });

  it("a list of people names nobody, a list of things leaves the person be", () => {
    each(ME, [
      [under("List all persons who sleep on the boat", ["Name"], ["Phone"]), [null, null]],
      [under("List the ports where you want to stop", ["Name"], ["Phone"]), ["Nadia Fortin", "418 555-0123"]],
    ]);
  });
});

describe("a name beside other names", () => {
  it("after « Builder », « Last name » and « First name » are the builder's", () => {
    each(ME, [
      [formOf("Phone", "Builder", "Last name", "First name", "Phone"), ["418 555-0123", null, null, null, null]],
      [formOf("Constructeur", "Nom de famille", "Prénom"), [null, null, null]],
      [formOf("Builder's name", "Your last name", "Your first name"), [null, "Fortin", "Nadia"]],
      [formOf("Builder", "Your last name", "Your first name"), [null, "Fortin", "Nadia"]],
      [formOf("Club", "Phone", "Last name"), [null, null, "Fortin"]],
      [formOf("A-number", "Phone"), [null, "418 555-0123"]],
      [formOf("Part 4 a", "Phone"), [null, "418 555-0123"]],
      [formOf("Boat name, if different from above", "Town"), [null, "Lévis"]],
      [formOf("Boat colour", "Last name", "First name"), [null, "Fortin", "Nadia"]],
    ]);
    each([...ME, "# Mother", "Last name: Roy"], [[formOf("Builder", "Mother's last name"), [null, "Roy"]]]);
  });

  it("« Name » is the whole name once more when both halves were asked, the other half when one was", () => {
    each(ME, [
      [under("About you", ["Last name"], ["First name"], ["Phone"], ["Name"]), ["Fortin", "Nadia", "418 555-0123", "Nadia Fortin"]],
      [under("Vous", ["Nom de famille"], ["Prénom"], ["Nom"]), ["Fortin", "Nadia", "Nadia Fortin"]],
      [under("About you", ["First name"], ["Name"]), ["Nadia", "Fortin"]],
      [under("About you", ["First name"], ["Phone"], ["Name (first and last)"]), ["Nadia", "418 555-0123", "Nadia Fortin"]],
      [under("Vous", ["Nom"], ["Prénom"]), ["Fortin", "Nadia"]],
    ]);
  });
});

describe("the employer", () => {
  const work = formOf("# Work", "Current employer");
  it("is not the choir that the files also name", () => {
    each([...ME, "Organization: Lévis Choir"], [[work, [null]], [under("Emploi", ["Employeur actuel"]), [null]]]);
    each([...ME, "Employer: Bakery Lune", "Organization: Lévis Choir"], [[work, ["Bakery Lune"]]]);
    each([...ME, "Emergency contact: Rose Roy", "Employer: Bakery Lune", "Organization: Lévis Choir"], [[work, [null]]]);
  });

  it("is the company of someone's work, and a company asked alone may be any", () => {
    each([...ME, "# Work", "Company: Pine Boats"], [[work, ["Pine Boats"]]]);
    each([...ME, "Company: Pine Boats"], [[under("About you", ["Company"]), ["Pine Boats"]]]);
    each([...ME, "Organization: Lévis Choir"], [[under("About you", ["Organization"]), ["Lévis Choir"]]]);
    each([...ME, "Employer: Bakery Lune"], [[under("Lending company information", ["Company"]), [null]]]);
  });
});

describe("a heading over the heading", () => {
  const town = (title, over) => [formOf(["Town", { title, over }], ["Phone", { title, over }])];
  it("says of whom the part is, when the closer one does not", () => {
    each(ME, [
      [town("2.1 Address", "Section 2. The dentist"), [null, null]],
      [town("2.1 Adresse", "Section 2. Le dentiste"), [null, null]],
      [town("2.1 Address", "For harbour use only"), [null, null]],
      [town("2.1 Address", "Section 2. The boat"), ["Lévis", "418 555-0123"]],
      [town("2.1 About you", "Section 2. The dentist"), ["Lévis", "418 555-0123"]],
    ]);
    assert.deepEqual([["2.1 Address", "The boat"], ["2.1 Address", "The dentist"], ["2.1 Address of the mother", "The dentist"]].map((two) => town(...two)[0][0].part), ["2.1 Address", "The dentist. 2.1 Address", "2.1 Address of the mother"]);
    const files = [...ME, "# Dentist", "Phone: 418 555-0142", "# Mother", "Phone: 418 555-0188"];
    each(files, [[town("2.1 How to reach the mother", "Section 2. The dentist"), [null, "418 555-0188"]]]);
    each(files, [[town("2.1 Address", "Section 2. The dentist"), [null, "418 555-0142"]], [town("2.1 The mother", "Section 2. The dentist"), [null, "418 555-0188"]]]);
  });

  it("the second line over a field may say where, when the first only says how", () => {
    const near = ["(month and year)", "Place of last landing"];
    each(ME, [
      [formOf("# Part 2", ["Town", { near }], ["Phone", { near }]), [null, "418 555-0123"]],
      [formOf("# Part 2", ["Town", { near: ["(in capitals)", "Write clearly", "Place of last landing"] }]), ["Lévis"]],
    ]);
  });
});

describe("a title that does not say everything", () => {
  it("« Regarding the care of » waits for a name; the end of a form's name does not", () => {
    each(ME, [
      [under("Regarding the care of", ["Last name"], ["Phone"]), [null, null]],
      [under("Entente avec", ["Nom de famille"], ["Téléphone"]), ["Fortin", "418 555-0123"]],
      [under("Concernant la garde de", ["Nom de famille"], ["Téléphone"]), [null, null]],
      [under("Application for a certificate of", ["Last name"], ["Phone"]), ["Fortin", "418 555-0123"]],
      [under("Regarding the care of", ["Your last name"], ["Applicant's phone"], ["Member's town"], ["Member's file. Postal code"]), ["Fortin", "418 555-0123", "Lévis", "G6V 2B3"]],
    ]);
  });

  it("the one who asks is the one who fills it in, and examples name nobody", () => {
    each(ME, [
      [under("Information about the person registering for the course", ["Last name"], ["Phone"]), ["Fortin", "418 555-0123"]],
      [under("To be completed by the person signing up", ["Last name"], ["Phone"]), ["Fortin", "418 555-0123"]],
      [under("Rempli par la personne qui présente la demande", ["Nom de famille"], ["Téléphone"]), ["Fortin", "418 555-0123"]],
      [under("Part 1", ["Name of the person requesting a berth"], ["Phone of the person agreeing to the rules"]), ["Nadia Fortin", "418 555-0123"]],
      [under("What you do (examples: dentist, teacher)", ["Phone"]), ["418 555-0123"]],
      [under("Métier (par exemple : dentiste, enseignant)", ["Téléphone"]), ["418 555-0123"]],
      [under("The person who sails with you", ["Last name"], ["Phone"]), [null, null]],
      [under("Your work (dentist)", ["Phone"]), [null]],
    ]);
  });

  it("someone the child lives with is not the one who fills it in", () => {
    for (const title of ["Person the child lives with", "Persons with whom the child resides", "Personne avec qui l’enfant habite", "Personnes chez qui il dort"]) each([...ME, ...ZOE], [[under(title, ["Last name"], ["Phone"]), [null, null]]]);
  });

  it("the other side of a case, and one more who asks, are others", () => {
    for (const title of ["Person you want to be kept away from", "Person you want protection from", "The person against whom you ask it", "Defendant", "Partie adverse", "La partie défenderesse", "Personne visée", "If more than one applicant, the next one", "Additional claimant", "S’il y a plus d’un demandeur"])
      each(ME, [[under(title, ["Last name"], ["Date of birth"], ["Town"]), [null, null, null]]]);
    for (const label of ["Defendant's town", "Respondent", "Opposing party", "Partie adverse", "Nom de la défenderesse", "Persons you want protection from", "Personne contre laquelle"]) assert.equal(roleOf(label), "other side", label);
    for (const title of ["Person asking for protection", "Applicant", "Partie demanderesse", "What you want from the harbour"]) each(ME, [[under(title, ["Town"], ["Date of birth"]), ["Lévis", "3 May 1980"]]]);
  });

  it("a word that the maker cut still says whom", () => {
    each([...ME, ...ZOE], [[formOf("# Crew", "Student. First name"), ["Zoé"]], [formOf("# Crew", "Student Spou. First name"), [null]]]);
  });

  it("friends and neighbours are others, one or many", () => {
    for (const title of ["Friends", "Neighbours", "Relatives", "Amis", "Voisins", "Your dependents", "Dependants", "Associés", "Actionnaires"]) each(ME, [[under(title, ["Last name"], ["Phone"]), [null, null]]]);
  });

  it("where one is a citizen is not where one lives, nor is a part for the harbour's use the person's", () => {
    const files = [...ME, "Country: Canada"];
    each(files, [[under("National of which country", ["Country"]), [null]], [under("Ressortissant du pays suivant", ["Pays"]), [null]], [under("Home address", ["Country"]), ["Canada"]]]);
    each(ME, [[under("For harbour use", ["Last name"], ["Town"]), [null, null]], [under("For the use of the boat", ["Town"]), ["Lévis"]]]);
  });
});

describe("the parts of a long name", () => {
  it("« 10.a » is a number, « if yes, the name of the club » is over what follows", () => {
    each(ME, [
      [under("Part 2", ["10.a. Phone"], ["Town. 10.b"], ["3.2. Last name"]), ["418 555-0123", "Lévis", "Fortin"]],
      [under("Part 2", ["Rowers. If you have a dentist, skip this. Town"], ["Phone. If you are the dentist, write your name."]), ["Lévis", "418 555-0123"]],
      [under("Part 2", ["Rowers. If yes, give the name of the dentist. Town"], ["If yes, give the name of the dentist. Phone"], ["If yes, give the name of the harbour pilot. Town"], ["Volunteer plumber's file. Town"]), [null, null, null, null]],
      [under("Part 2", ["Other names used. Last name"], ["Last name"]), [null, "Fortin"]],
      [under("Part 2", ["Town. If you have two, write the first."], ["Phone. If you have no phone, leave this empty."]), ["Lévis", "418 555-0123"]],
    ]);
  });

  it("the half of a name that only the maker says", () => {
    each(ME, [
      [under("Work", ["Employee name", "Employee name first"], ["Employee name", "Employee name last"], ["Employee name", "Employee name middle"]), ["Nadia", "Fortin", null]],
      [formOf("# Work", ["Employee name", { also: "Employee name in capitals" }]), ["Nadia Fortin"]],
      [under("Work", ["Name first"], ["Name last"]), ["Nadia", "Fortin"]],
    ]);
  });

  it("« Date » stays a date of the day, whatever the maker calls it", () => {
    const [field] = formOf("# The end", ["Date", { also: "Date of birth" }]);
    assert.equal(field.label, "Date");
    each(ME, [[[field], [null]], [formOf("# You", ["Field 7", { also: "Date of birth" }]), ["3 May 1980"]]]);
  });

  it("an answer asked again « from section 1 » is of the person of section 1", () => {
    const again = (title) => formOf("# Section 1. You", "Last name", "First name", `# ${title}`, "Last name, from section 1", "First name from section 1", "Last name");
    each(ME, [[again("Section 3. The translator"), ["Fortin", "Nadia", "Fortin", "Nadia", null]], [again("Section 3. Traducteur"), ["Fortin", "Nadia", "Fortin", "Nadia", null]]]);
  });

  it("« work » at the end of a sentence is not the phone at work", () => {
    const beside = (label) => formOf("# Phones", "Cell", label);
    each(ME, [
      [beside("Work (rowers, sailors, harbour keepers)"), [null, null]],
      [beside("Work"), [null, "418 555-0177"]],
      [beside("Work (with the area code, ten digits)"), [null, "418 555-0177"]],
      [beside("Work (daytime)"), [null, "418 555-0177"]],
    ]);
  });
});

describe("a street beside a line for the town", () => {
  it("gets the street alone", () => {
    each(ME, [
      [under("You", ["Address"], ["City, Province, Postal code"]), ["8 Pine Road", "Lévis, QC G6V 2B3"]],
      [under("You", ["Address"], ["Phone"]), [HOME, "418 555-0123"]],
    ]);
    const line = formOf("City, Province, Postal code");
    each(["Address: 8 Pine Road, Lévis, QC G6V 2B3", "Mailing address: 8 Pine Road, LEVIS, QC G6V 2B3"], [[line, ["Lévis, QC G6V 2B3"]]]);
    each(["Address: 8 Pine Road, Lévis, QC G6V 2B3", "Mailing address: 2 Elm Street, Matane, QC G4W 1A1"], [[line, [null]]]);
  });
});
