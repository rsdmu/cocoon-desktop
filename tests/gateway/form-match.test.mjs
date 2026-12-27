import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { least, takesLess } from "./_clock.mjs";
import { p } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { fieldsOf } = await load("gateway/engine/form/fields.js");
const { factsIn, factsSaid } = await load("gateway/engine/form/facts.js");
const { match } = await load("gateway/engine/form/match.js");
const { asksToFill } = await load("gateway/engine/form/ask.js");
const { filledRuns, filledText, blanksIn } = await load("gateway/engine/form/blanks.js");
const { dateLike } = await load("gateway/engine/form/dates.js");
const { askedBy, isPersonal, isForOffice } = await load("gateway/engine/form/labels.js");

const LINE = "____________";
/** « # Title » is a heading, a list of rows is a table, the rest are paragraphs. */
const blocks = (...lines) => lines.map((line, i) => {
  if (Array.isArray(line)) return { id: `b${i}`, type: "table", headers: line[0], rows: line.slice(1), author: "source" };
  return line.startsWith("# ") ? { ...p(`b${i}`, line.slice(2)), type: "heading", level: 2 } : p(`b${i}`, line);
});
const file = (...lines) => ({ kind: "text", blocks: blocks(...lines) });
const pdf = (...lines) => ({ kind: "source", mime: "application/pdf", pages: [{ number: 1, ocr: false, text: lines.join("\n") }] });
const sheet = (...rows) => ({ kind: "sheet", sheets: [{ id: "s", name: "People", charts: [], rows: rows.map((row) => row.map((value) => ({ value }))) }] });
const facts = (contents, name = "me.docx") => contents.flatMap((content, i) => factsIn(content, { sourcePath: `/ok/${i}-${name}`, fileName: name }, "en"));

/** What each field gets: its answer, « several », « you » or null. */
function filled(form, contents, said = "", halves = {}) {
  const fields = fieldsOf(blocks(...form), halves);
  const { found, several } = match(fields, facts(contents), factsSaid(said));
  return fields.filter((field) => !field.loose || found.has(field)).map((field) => [field.label, field.personal ? "you" : several.has(field) ? "several" : (found.get(field)?.value ?? null)]);
}
const answers = (...args) => filled(...args).map(([, answer]) => answer);
const ME = file("Name: Nadia Fortin", "Phone: 418 555-0123", "Email: nadia@example.org", "Address: 8 Pine Road, Lévis, QC G6V 2B3");

describe("the places to fill", () => {
  const labels = (...form) => fieldsOf(blocks(...form)).map((field) => field.label);

  it("are lines, dots, boxes for letters, wide spaces, brackets and the prompts of Word", () => {
    assert.deepEqual(labels(`Name: ${LINE}`, "Phone: ........", "City |__|__|__|", "Email:      Town:      School: x", "I live at [your address].", "Job: Click or tap here to enter text.", "Métier : Cliquez ou appuyez ici pour entrer du texte."),
      ["Name", "Phone", "City", "Email", "Town", "your address", "Job", "Métier"]);
    assert.deepEqual(labels("See note [1], and wait... then go.", "The office is open: come in.", "A well_known word"), []);
    const lined = [{ text: "Name " }, { text: "\t\t", underline: true }, { text: " Age" }];
    assert.deepEqual(blanksIn("Name \t\t Age", lined), [{ from: 5, to: 7 }]);
  });

  it("are named by the words before them, under them in brackets, or above them", () => {
    assert.deepEqual(labels(LINE, "(full name)", LINE, "(address)", LINE, "Signature"), ["full name", "address", "Signature"]);
    assert.deepEqual(labels(`Between ${LINE} (the landlord) and ${LINE} (the tenant)`), ["the landlord", "the tenant"]);
    assert.deepEqual(labels("Home address", LINE), ["Home address"]);
    assert.deepEqual(labels(`Name: Nadia Fortin  Job: ${LINE}`, `Name: Nadia Fortin Phone: ${LINE}`, `Rule 3: the tenant: ${LINE}`), ["Job", "Phone", "Rule 3: the tenant"]);
  });

  it("in a table stand beside a label, under it, or where a row and a column meet", () => {
    assert.deepEqual(labels([["Name", "", "Phone", ""], ["City", "", "", ""]]), ["Name", "Phone", "City"]);
    assert.deepEqual(labels([["First name", "Last name"], ["", ""], ["City", "Postal code"], ["", ""]]), ["First name", "Last name", "City", "Postal code"]);
    assert.deepEqual(fieldsOf(blocks([["", "Home", "Work"], ["Phone", "", ""]])).map((field) => field.asked.key), ["home phone", "work phone"]);
    assert.deepEqual(labels([["Name", "Phone"], ["Omar", "418 555-0100"]]), []);
  });

  it("a list to fill is one question, and a merged cell is no place to write", () => {
    const [list, ...rest] = fieldsOf(blocks([["School", "Year"], ["", ""], ["", ""], ["", ""]]));
    assert.deepEqual([list.label, list.list, rest], ["School, Year", true, []]);
    assert.deepEqual(filled([[["Name"], [""], [""], [""]]], [ME]), [["Name", null]]);
    const merged = blocks([["Applicant", ""], ["Name", ""], ["Notes", ""]]);
    assert.deepEqual(fieldsOf(merged, { b0: ["0:1", "2:1"] }).map(({ label, part }) => [label, part]), [["Name", "Applicant"]]);
  });

  it("leaves to the person what one signs, ticks or swears, and the day of it; the part of the office is not shown", () => {
    const form = [`Signature: ${LINE}  Date: ${LINE}`, "☐ I agree to receive the newsletter.", `Je, soussignée, ${LINE}, déclare que tout ce qui est écrit plus haut est vrai.`, "# For office use only", `Received by: ${LINE}`];
    assert.deepEqual(filled(form, [file("Signature: Nadia", "Date: 3 May 2026", "Received by: Omar")]).map(([, answer]) => answer), ["you", "you", "you", "you"]);
    assert.deepEqual(answers([`I, ${LINE}, hereby declare that all the facts written on this page are true.`], [ME], "My name is Nadia"), ["you"]);
    assert.deepEqual([isPersonal("Initiales"), isPersonal("Design"), isForOffice("Réservé à l’administration"), isForOffice("Office phone")], [true, false, true, false]);
  });
});

describe("the answers", () => {
  it("are found under another name of the same thing, in both languages", () => {
    assert.deepEqual(answers([`Nom complet : ${LINE}`, `Courriel : ${LINE}`, `N° de téléphone : ${LINE}`], [ME]), ["Nadia Fortin", "nadia@example.org", "418 555-0123"]);
    assert.deepEqual(answers([`E-mail address: ${LINE}`, `Date of birth: ${LINE}`], [file("Courriel : nadia@example.org", "Née le : 3 mai 1990")]), ["nadia@example.org", "3 mai 1990"]);
  });

  it("follow from what is said: the parts of a name and of an address", () => {
    assert.deepEqual(answers([`First name: ${LINE}`, `Last name: ${LINE}`, `Address: ${LINE}`, `City: ${LINE}`, `Province: ${LINE}`, `Postal code: ${LINE}`], [ME]), ["Nadia", "Fortin", "8 Pine Road", "Lévis", "QC", "G6V 2B3"]);
    assert.deepEqual(answers([`Address: ${LINE}`], [ME]), ["8 Pine Road, Lévis, QC G6V 2B3"]);
    assert.deepEqual(answers([`Nom : ${LINE}`, `Prénom : ${LINE}`], [file("Prénom : Nadia", "Nom : Fortin")]), ["Fortin", "Nadia"]);
    assert.deepEqual(answers([`Nom et prénom : ${LINE}`], [file("Prénom : Nadia", "Nom de famille : Fortin")]), ["Fortin Nadia"]);
    assert.deepEqual(answers([`First name: ${LINE}`], [file("Name: Ana Maria Lopez")]), [null], "nothing says where the family name starts");
  });

  it("are about the same person: nobody else's phone is taken", () => {
    const family = file("Name: Nadia Fortin", "# Father", "Name: Omar Fortin", "Phone: 418 555-0177", "# Emergency", "Name: Lise Roy", "Phone: 418 555-0188");
    const form = [`Name: ${LINE}`, `Phone: ${LINE}`, "# Mother", `Name: ${LINE}`, "# Emergency contact", `Name: ${LINE}`, `Phone: ${LINE}`, `Father’s phone: ${LINE}`];
    assert.deepEqual(answers(form, [family]), ["Nadia Fortin", null, null, "Lise Roy", "418 555-0188", "418 555-0177"]);
    assert.deepEqual(answers(["# Personne à joindre en cas d’urgence", `Nom : ${LINE}`], [family]), ["Lise Roy"]);
    assert.deepEqual(answers([`Name: ${LINE}`, `Phone: ${LINE}`], [file("# Work experience", "Clerk, City Hall", "Phone: 418 555-0111", "# References", "Name: Omar Roy")]), [null, null]);
  });

  it("the same question under two titles takes the answer of the same title only", () => {
    const form = ["# Delivery", `City: ${LINE}`, "# Billing", `City: ${LINE}`];
    assert.deepEqual(answers(form, [file("# Billing", "City: Lévis")]), [null, "Lévis"]);
    assert.deepEqual(answers(["# Part A", `City: ${LINE}`, "# Part B", `City: ${LINE}`], [file("City: Lévis")]), [null, null]);
    assert.deepEqual(answers(["# Part A", `City: ${LINE}`, "# Part B", `City: ${LINE}`], [], "My city is Lévis"), [null, null]);
  });

  it("of a child or a student are those of the child, not of the parent who wrote", () => {
    const parent = file("Name: Nadia Fortin", "Phone: 418 555-0123", "School: École des Pins");
    assert.deepEqual(answers(["# Student", `Name: ${LINE}`, `School: ${LINE}`, "# Parent", `Name: ${LINE}`], [parent]), [null, "École des Pins", null]);
    // A school has a phone, and no allergies nor birth date: these are of the one before it.
    const child = file("# Child", "Name: Zoé Fortin", "School: École des Pins", "Allergies: peanuts", "Phone: 418 555-0150", "# Emergency", "Contact: Omar Haddad", "Employer: Acme", "Date of birth: 4 May 1980");
    assert.deepEqual(filled(["# Child", `Name: ${LINE}`, `School: ${LINE}`, `Allergies: ${LINE}`, `Birth date: ${LINE}`, `Phone: ${LINE}`], [child]).map(([, answer]) => answer), ["Zoé Fortin", "École des Pins", "peanuts", null, "418 555-0150"]);
    assert.deepEqual(answers(["# Child", `Allergies: ${LINE}`, `Phone: ${LINE}`], [child]), ["peanuts", null], "the phone is of the school");
    assert.deepEqual(answers(["# Contact", `Emergency contact: ${LINE}`, "# Child", `School: ${LINE}`, `Allergies: ${LINE}`], [child]), [null, "École des Pins", "peanuts"]);
    assert.deepEqual(answers(["# Student", `Name: ${LINE}`, `Student number: ${LINE}`], [file("Name: Léo Roy", "Student number: 7781")]), ["Léo Roy", "7781"]);
    assert.deepEqual(answers(["# Child", `Name: ${LINE}`, "# Other", `Allergies: ${LINE}`], [file("# Child", "Name: Léo Roy", "Allergies: nuts")]), ["Léo Roy", "nuts"]);
  });

  it("two different ones are none, the same one twice is one with both places, and the request has the last word", () => {
    const other = file("Telephone: 418 555-0199");
    assert.deepEqual(filled([`Phone: ${LINE}`], [ME, other]), [["Phone", "several"]]);
    const fields = fieldsOf(blocks(`Phone: ${LINE}`));
    const { found } = match(fields, facts([ME, file("Tél. : (418) 555-0123")]), []);
    assert.deepEqual([...found.values()].map(({ value, sources }) => [value, sources.length]), [["418 555-0123", 2]]);
    assert.deepEqual(answers([`Phone: ${LINE}`], [ME, other], "Fill it in, my phone is 418 555-0150."), ["418 555-0150"]);
  });

  it("look like what is asked", () => {
    assert.deepEqual(answers([`Phone: ${LINE}`, `Email: ${LINE}`, `City: ${LINE}`, `Postal code: ${LINE}`], [file("Phone: ask me", "Email: not yet", "City: 14 rooms", "Postal code: unknown")]), [null, null, null, null]);
    assert.deepEqual(answers([`Date: ${LINE}`, `Number: ${LINE}`, `Other: ${LINE}`], [file("Date: 3 May 2026", "Number: 12", "Other: none")]), [null, null, null], "too little is said to know what it is");
    assert.deepEqual(answers([`Hobby: ${LINE}`, `Today’s date: ${LINE}`], [file(`Hobby: ${LINE}`, "Today’s date: 3 May 2020")]), [null, null], "another form, not filled, and the day it was written");
  });

  it("are read in a table, a sheet, a PDF and an email", () => {
    const form = [`Name: ${LINE}`, `Phone: ${LINE}`];
    const both = ["Nadia Fortin", "418 555-0123"];
    assert.deepEqual(answers(form, [file([["Name", "Nadia Fortin"], ["Phone", "418 555-0123"]])]), both);
    assert.deepEqual(answers(form, [sheet(["Name", "Phone"], both)]), both);
    assert.deepEqual(answers(form, [pdf("Name: Nadia Fortin", "Phone | 418 555-0123")]), both);
    assert.deepEqual(answers(form, [{ kind: "email", email: { to: [], cc: [], subject: "", replyTo: { text: "Hello,\nName: Nadia Fortin\nTel. 418 555-0123" }, blocks: [] } }]), both);
    assert.deepEqual(answers(form, [sheet(["Name", "Phone"], both, ["Omar Roy", "418 555-0100"])]), [null, null], "a list of people is about none of them");
  });

  it("dates take the form that is asked, when they can be read in one way only", () => {
    for (const [said, label, wanted] of [["3 May 2012", "Date of birth (YYYY-MM-DD)", "2012-05-03"], ["le 3 mai 2012", "Né le (jj/mm/aaaa)", "03/05/2012"], ["May 3, 2012", "(MM/DD/YY)", "05/03/12"], ["2012-05-03", "(DD.MM.YYYY)", "03.05.2012"], ["03/05/2012", "(YYYY-MM-DD)", "03/05/2012"], ["31 June 2012", "(YYYY-MM-DD)", "31 June 2012"], ["3 May 2012", "Date of birth", "3 May 2012"]]) assert.equal(dateLike(said, label), wanted, said);
  });
});

describe("whose it is", () => {
  const NADIA = file("Name: Nadia Fortin", "Phone: 418 555-0123", "Email: nadia@example.org", "Address: 8 Pine Road, Lévis, QC G6V 2B3", "Date of birth: 3 May 1980");
  const blank = (...labels) => labels.map((label) => `${label}: ${LINE}`);
  const [tel, street, born] = ["418 555-0123", "8 Pine Road, Lévis, QC G6V 2B3", "3 May 1980"];

  it("in a form, a line about someone else is about them until the person is named again, or a title comes", () => {
    for (const [labels, wanted] of [
      [["Name", "Phone", "Emergency contact", "Phone"], ["Nadia Fortin", tel, null, null]],
      [["Nom", "Téléphone", "Personne à joindre en cas d’urgence", "Téléphone"], ["Nadia Fortin", tel, null, null]],
      [["Employer", "Address", "Phone"], [null, null, null]],
      [["Employeur", "Adresse", "Téléphone"], [null, null, null]],
      [["Landlord", "Address", "Tenant", "Address", "Phone"], [null, null, null, null, null]],
      [["Propriétaire", "Adresse", "Locataire", "Adresse", "Téléphone"], [null, null, null, null, null]],
      [["Child’s name", "Date of birth", "Address", "Parent’s name", "Phone"], [null, null, null, null, null]],
      [["Nom de l’enfant", "Date de naissance", "Adresse", "Nom du parent", "Téléphone"], [null, null, null, null, null]],
      [["Mother’s name", "Phone", "Father’s name", "Phone"], [null, null, null, null]],
      [["Nom de la mère", "Téléphone", "Nom du père", "Téléphone"], [null, null, null, null]],
      [["Pet’s name", "Breed", "Date of birth"], [null, null, null]],
      [["Nom de l’animal", "Race", "Date de naissance"], [null, null, null]],
      [["Witness name", "Address", "Insurance company", "Phone"], [null, null, null, null]],
      [["Nom du témoin", "Adresse", "Compagnie d’assurance", "Téléphone"], [null, null, null, null]],
      [["School", "Phone", "Name", "Phone"], [null, null, "Nadia Fortin", tel]],
      [["Name", "Company", "Address", "Phone"], ["Nadia Fortin", null, null, tel]],
      [["Previous address", "City", "Phone", "Current address", "City"], [null, null, tel, "8 Pine Road", "Lévis"]],
    ]) {
      assert.deepEqual(answers(blank(...labels), [NADIA]), wanted, labels.join());
      assert.deepEqual(answers([blank(...labels).join("  ")], [NADIA]), wanted, `${labels.join()}, on one line`);
      assert.deepEqual(answers([labels.map((label) => [label, ""])], [NADIA]), wanted, `${labels.join()}, in a table`);
    }
  });

  it("a first and a last name are of whom the words before them say", () => {
    const four = (who) => answers(blank(`${who}. First name`, `${who}. Last name`, "Date of birth", "Phone"), [file("Name: Nadia Fortin", "Date of birth: 3 May 1980", "Phone: 418 555-0123")]);
    assert.deepEqual(four("Name of the person whose file you want"), [null, null, null, null]);
    assert.deepEqual(four("Name of the person making this request"), ["Nadia", "Fortin", "3 May 1980", tel]);
  });

  it("so are those whom no list of words knows", () => {
    const others = ["Veterinarian", "Dog walker", "Bank", "Clinic", "Baby’s name", "Name of the club", "Reference 1", "Parent 2", "Person authorized to pick up the child", "Referred by", "Garderie", "Notaire", "Nom du chien", "Promeneur", "Nom de la troupe", "Référence 2", "Personne autorisée à venir chercher l’enfant", "Recommandé par"];
    for (const other of others) assert.deepEqual(answers(blank(other, "Phone", "Address", "Name", "Email"), [NADIA]), [null, null, null, "Nadia Fortin", "nadia@example.org"], other);
    for (const [title, wanted] of [["Veterinarian", null], ["Garderie", null], ["Bank details", null], ["Daycare registration form", tel], ["Formulaire d’adhésion à la clinique", tel], ["Your details", tel]]) assert.deepEqual(answers([`# ${title}`, ...blank("Phone")], [NADIA]), [wanted], title);
  });

  it("a label is about one word, not about any word in it", () => {
    const others = ["Health professional", "Training centre", "Department secretary", "Course instructor", "Account holder", "Unit supervisor", "Status of the child", "Date of birth of the spouse", "From", "Other", "Responsable de la section", "Centre de santé", "Service de la paie", "Titulaire du compte", "Équipe médicale", "Chef d’équipe", "État du conjoint", "Conseiller en formation", "Autre"];
    for (const other of others) {
      assert.deepEqual(answers(blank("Name", other, "Phone"), [NADIA]), ["Nadia Fortin", null, null], other);
      for (const value of ["Luc Roy", "Pine Centre inc.", "the one on Main Street"]) assert.deepEqual(answers(blank("Name", "Phone"), [file("Name: Nadia Fortin", `${other}: ${value}`, "Phone: 418 555-0999")])[1], null, `${other}: ${value}`);
    }
  });

  it("a value that is a name is someone else, whatever its label", () => {
    for (const label of ["Notes", "Level", "Remarques", "Niveau", "Cours"]) {
      assert.deepEqual(answers(blank("Phone"), [file("Name: Nadia Fortin", `${label}: Luc Roy`, "Phone: 418 555-0999")]), [null], label);
      assert.deepEqual(answers(blank("Phone"), [file("Name: Nadia Fortin", `${label}: two`, "Phone: 418 555-0123")]), [tel], label);
    }
    assert.deepEqual(answers(blank("Phone"), [file("Name: Nadia Fortin", "Nickname: Nana Fortin", "Phone: 418 555-0123")]), [tel]);
  });

  it("two of a kind are two persons", () => {
    const two = file("Name: Nadia Fortin", "Brother: Luc Roy", "Phone: 418 555-0999", "Dentiste : Omar Roy", "Téléphone : 418 555-0888", "Coordinator: Ana Silva", "Phone: 418 555-0777");
    assert.deepEqual(answers(blank("Sister", "Phone", "Doctor", "Phone", "Treasurer", "Phone"), [two]), [null, null, null, null, null, null]);
    assert.deepEqual(answers(blank("Frère", "Téléphone", "Dentist", "Phone", "Coordinator", "Phone"), [two]), ["Luc Roy", "418 555-0999", "Omar Roy", "418 555-0888", "Ana Silva", "418 555-0777"]);
  });

  it("what is said of the same person changes nothing", () => {
    for (const label of ["Gender", "T-shirt size", "Preferred language", "Reason for the visit", "How did you hear of us?", "Member number", "Relationship to the child", "Number of children", "Years of experience", "Maiden name", "Place of birth", "Taille", "Langue parlée", "Motif de la demande", "Numéro de client", "Lien avec l’enfant", "Nombre d’enfants", "Niveau de scolarité", "Langue maternelle", "Nom de jeune fille", "État civil", "Lieu de naissance"]) assert.deepEqual(answers(blank("Name", label, "Phone"), [NADIA]), ["Nadia Fortin", null, tel], label);
    for (const label of ["Applicant’s name", "Name of the participant", "Member", "Nom du demandeur", "Candidate"]) assert.deepEqual(answers(blank("Vet", "Phone", label, "Phone"), [NADIA]), [null, null, "Nadia Fortin", tel], label);
    const notes = file("Name: Nadia Fortin", "Favourite colour: blue", "Newsletter: yes", "Locker: 212", "Phone: 418 555-0123", "Dog walker: Luc Roy", "Phone: 418 555-0999");
    assert.deepEqual(answers(blank("Phone", "Dog walker", "Phone"), [notes]), [tel, "Luc Roy", "418 555-0999"]);
  });

  it("nor does what they ask for, or their car; someone in the plural is still someone", () => {
    for (const label of ["Preferred session", "Days available", "Position applied for", "Make and model", "Plate", "Program of study", "Course requested", "Cours choisi", "Jours disponibles", "Marque et modèle", "Programme d’études", "Loisirs particuliers", "Session demandée", "Current position", "Emploi actuel"]) assert.deepEqual(answers(blank("Name", label, "Phone"), [NADIA]), ["Nadia Fortin", null, tel], label);
    for (const other of ["Kids’ club leader", "Girls' coach", "Parents’ employer", "Sports program", "Fire department", "Preferred clinic", "Desired school", "Programme de garde", "École demandée", "Garderie souhaitée"]) assert.deepEqual(answers(blank("Name", other, "Phone"), [NADIA]), ["Nadia Fortin", null, null], other);
  });

  it("a label that ends before a name waits for someone, whatever it starts with", () => {
    const waits = ["Class led by", "Hours agreed with", "Medication prescribed by", "Plate registered to", "Number of visits made by", "Hours spent with whom", "Cours suivi avec", "Niveau évalué par", "Plaque au nom de", "Permis délivré à", "Heures passées avec qui", "Langue enseignée par (nom)"];
    for (const other of waits) assert.deepEqual(answers(blank("Name", other, "Phone"), [NADIA]), ["Nadia Fortin", null, null], other);
    for (const own of ["Relationship to", "Lien avec", "Position applied for", "Course applied for"]) assert.deepEqual(answers(blank("Name", own, "Phone"), [NADIA]), ["Nadia Fortin", null, "418 555-0123"], own);
  });

  it("the present job stands under a title of its own; after a parent, it may be the parent's", () => {
    const job = (title) => [`# ${title}`, "Employer: Lévis Library", "Position: Clerk"];
    const [contact, father] = [["# Emergency contact", "Name: Omar Roy"], ["# Father", "Name: Omar Roy"]];
    const form = blank("Name", "Employer", "Position");
    for (const title of ["Current employment", "Present job", "Emploi actuel"]) {
      assert.deepEqual(answers(form, [file("Name: Nadia Fortin", ...job(title))]), ["Nadia Fortin", "Lévis Library", "Clerk"], title);
      assert.deepEqual(answers(form, [file("Name: Nadia Fortin", ...contact, ...job(title))]), ["Nadia Fortin", "Lévis Library", "Clerk"], title);
      assert.deepEqual(answers(form, [file("Name: Nadia Fortin", ...father, ...job(title))]), ["Nadia Fortin", null, null], title);
      const parts = (who) => [...blank("Name"), `# ${who}`, ...blank("Name"), `# ${title}`, ...blank("Employer", "Position")];
      assert.deepEqual(answers(parts("Emergency contact"), [file("Name: Nadia Fortin", ...job(title))]), ["Nadia Fortin", null, "Lévis Library", "Clerk"], title);
      assert.deepEqual(answers(parts("Spouse"), [file("Name: Nadia Fortin", ...job(title))]), ["Nadia Fortin", null, null, null], title);
    }
    assert.deepEqual(answers(["# Father", ...blank("Position, current employer")], [file("Name: Nadia Fortin", ...job("Present job"))]), [null]);
    const both = file("Name: Nadia Fortin", ...job("Current employment"), "# Previous employment", "Employer: Old Mill Bakery", "Position: Baker");
    assert.deepEqual(answers(form, [both]), ["Nadia Fortin", "Lévis Library", "Clerk"]);
    assert.deepEqual(answers(["# Current employment", ...blank("Employer", "Position"), "# Previous employment", ...blank("Employer", "Position")], [both]), ["Lévis Library", "Clerk", "Old Mill Bakery", "Baker"]);
  });

  it("an employer is of the one named before, and a job is of the person; an earlier one stays an earlier one", () => {
    const now = file("Name: Nadia Fortin", "Phone: 418 555-0123", "Employer: Lévis Library", "Position: Clerk", "Phone: 418 555-0177");
    const cv = file("Name: Nadia Fortin", "Phone: 418 555-0123", "# Work experience", "Employer: Old Mill Bakery", "Position: Baker", "Phone: 418 555-0166", "# Education", "School: Cégep de Lévis");
    for (const labels of [["Employer", "Position", "Phone"], ["Current employer", "Job title", "Phone"], ["Employeur actuel", "Poste", "Téléphone"]]) {
      assert.deepEqual(answers(blank(...labels), [now]), ["Lévis Library", "Clerk", "418 555-0177"], labels.join());
      assert.deepEqual(answers(blank(...labels), [cv]), [null, null, null], labels.join());
      assert.deepEqual(answers(["# Emploi actuel", ...blank(...labels)], [now]), ["Lévis Library", "Clerk", "418 555-0177"], labels.join());
      assert.deepEqual(answers(["# Current job", ...blank(...labels)], [cv]), [null, null, null], labels.join());
      assert.deepEqual(answers(blank("Mother’s name", ...labels), [now]), [null, null, null, null], labels.join());
    }
    assert.deepEqual(answers(blank("Position"), [now]), ["Clerk"]);
    assert.deepEqual(answers(["# Previous job", ...blank("Employer", "Position", "Phone")], [cv]), ["Old Mill Bakery", "Baker", "418 555-0166"]);
    assert.deepEqual(answers(blank("Employer"), [file("Name: Nadia Fortin", "# Work experience", "Name of the employer: Old Mill Bakery")]), [null]);
    for (const title of ["Current job", "Emploi actuel"]) assert.deepEqual(answers([`# ${title}`, ...blank("Phone")], [NADIA]), [null], title);
    const mother = file("Mother: Lise Roy", "Employer: Acme", "Phone: 418 555-0155", "Position: Nurse");
    assert.deepEqual(answers(blank("Mother", "Employer", "Phone"), [mother]), ["Lise Roy", "Acme", "418 555-0155"]);
    assert.deepEqual(answers(blank("Mother", "Position"), [mother]), ["Lise Roy", "Nurse"]);
    assert.deepEqual(answers(blank("Mother’s name", "Employer"), [file("# Mother", "Name: Lise Roy", "Employer: Acme")]), ["Lise Roy", "Acme"]);
    assert.deepEqual(answers(blank("Spouse’s employer", "Position", "Date of birth"), [now, NADIA]), [null, null, null]);
    assert.deepEqual(answers(blank("Newsletter", "Employer"), [now]), [null, "Lévis Library"]);
  });

  it("also when the line about someone else is answered already", () => {
    assert.deepEqual(answers(["Emergency contact: Lise Roy", `Phone: ${LINE}`], [NADIA]), [null]);
    assert.deepEqual(answers([`Emergency contact: Lise Roy  Phone: ${LINE}`], [NADIA]), [null]);
    assert.deepEqual(answers([[["Conjoint", "Omar Roy"], ["Téléphone", ""]]], [NADIA]), [null]);
    assert.deepEqual(answers([[["Name", "Nadia Fortin"], ["Phone", ""]]], [NADIA]), [tel]);
  });

  it("a title gives the person back, and the same question twice under one title is answered once", () => {
    assert.deepEqual(answers([...blank("Emergency contact", "Phone"), "# About you", ...blank("Phone", "Date of birth")], [NADIA]), [null, null, tel, born]);
    assert.deepEqual(answers(blank("Phone", "Email", "Phone"), [NADIA]), [tel, "nadia@example.org", null]);
    assert.deepEqual(answers(["Phone: 418 555-0100", `Phone: ${LINE}`], [NADIA]), [null], "the first is answered already");
  });

  it("their own answers go to them", () => {
    const all = file("Name: Nadia Fortin", "Phone: 418 555-0123", "Emergency contact: Lise Roy", "Phone: 418 555-0188", "Employer: Lévis Library", "Address: 5 Main Street, Lévis, QC G6V 1A1");
    assert.deepEqual(answers(blank("Name", "Phone", "Emergency contact", "Phone", "Employer", "Address"), [all]), ["Nadia Fortin", tel, "Lise Roy", "418 555-0188", "Lévis Library", "5 Main Street, Lévis, QC G6V 1A1"]);
    assert.deepEqual(answers(blank("Nom", "Téléphone", "Adresse"), [all]), ["Nadia Fortin", tel, null]);
    assert.deepEqual(answers(blank("Emergency contact", "Phone"), [file("Name: Nadia Fortin", "Emergency contact: Luc Roy", "12 Elm Street", "Phone: 418 555-0999")]), ["Luc Roy", "418 555-0999"]);
    assert.deepEqual(answers(blank("Emergency contact", "Phone"), [file("Name: Nadia Fortin", "Emergency contact", "Luc Roy", "Phone: 418 555-0999")]), [null, "418 555-0999"], "a name under the title is no title");
    assert.deepEqual(answers(blank("Member number", "Numéro de membre"), [file("Name: Nadia Fortin", "Member number: 4412", "Numéro de membre : 4412")]), ["4412", "4412"]);
  });

  it("in a file, what follows someone else is theirs", () => {
    const you = blank("Name", "Phone", "Date of birth", "City");
    for (const [what, content, wanted] of [
      ["after an emergency contact", file("Name: Nadia Fortin", "Emergency contact: Luc Roy", "Phone: 418 555-0999"), ["Nadia Fortin", null, null, null]],
      ["the same in French", file("Nom : Nadia Fortin", "Personne à joindre en cas d’urgence : Luc Roy", "Téléphone : 418 555-0999"), ["Nadia Fortin", null, null, null]],
      ["with a line of address between", file("Name: Nadia Fortin", "Emergency contact: Luc Roy", "12 Elm Street", "Phone: 418 555-0999"), ["Nadia Fortin", null, null, null]],
      ["in a table", file([["Name", "Nadia Fortin"], ["Spouse", "Luc Roy"], ["Phone", "418 555-0999"], ["Date of birth", "4 June 1979"]]), ["Nadia Fortin", null, null, null]],
      ["in a table in French", file([["Nom", "Nadia Fortin"], ["Conjoint", "Luc Roy"], ["Téléphone", "418 555-0999"], ["Date de naissance", "4 juin 1979"]]), ["Nadia Fortin", null, null, null]],
      ["under a title, and a name without a label", file("Name: Nadia Fortin", "City: Lévis", "Date of birth: 3 May 1980", "Emergency contact", "Luc Roy", "Phone: 418 555-0999"), ["Nadia Fortin", null, "3 May 1980", "Lévis"]],
      ["the same in French", file("Nom : Nadia Fortin", "Ville : Lévis", "Date de naissance : 3 mai 1980", "Conjoint", "Luc Roy", "Téléphone : 418 555-0999"), ["Nadia Fortin", null, "3 mai 1980", "Lévis"]],
      ["after a title that is no one’s", file("Name: Nadia Fortin", "Email: nadia@example.org", "City: Lévis", "Pine Plumbing", "Phone: 418 555-0999"), ["Nadia Fortin", null, null, "Lévis"]],
      ["under a list of numbers", file("Name: Nadia Fortin", "City: Lévis", "Vet", "Phone: 418 555-0999"), ["Nadia Fortin", null, null, "Lévis"]],
      ["after a title on the same person", file("Name: Nadia Fortin", "Health", "Date of birth: 3 May 1980", "City: Lévis"), ["Nadia Fortin", null, "3 May 1980", "Lévis"]],
      ["the name last", file("Phone: 418 555-0123", "City: Lévis", "Name: Nadia Fortin"), ["Nadia Fortin", tel, null, "Lévis"]],
      ["two people", file("Name: Nadia Fortin", "Phone: 418 555-0123", "Name: Paul Tremblay", "City: Laval"), ["several", null, null, null]],
      ["two people in French", file("Nom : Nadia Fortin", "Téléphone : 418 555-0123", "Nom : Paul Tremblay", "Ville : Laval"), ["several", null, null, null]],
      ["a letter", file("Pine School", "100 School Street, Laval, QC H7A 1A1", "Tel. 450 555-0100", "Dear Nadia Fortin,", "The school opens on Monday.", "City: Laval"), [null, null, null, null]],
      ["a letter in French", pdf("École des Pins", "Tél. : 450 555-0100", "Ville : Laval", "Chère Nadia Fortin,", "L’école ouvre lundi."), [null, null, null, null]],
      ["an invoice", pdf("Pine Plumbing", "Phone: 450 555-0100", "Email: info@pine.example", "Invoice: 1204", "Bill to: Nadia Fortin", "City: Laval"), [null, null, null, null]],
      ["an invoice in French", pdf("Plomberie des Pins", "Téléphone : 450 555-0100", "Courriel : info@pins.example", "Facture : 1204", "Facturer à : Nadia Fortin"), [null, null, null, null]],
      ["a leaflet", file("Lévis Library", "Open every day until nine, and on Sundays until five.", "Phone: 418 555-0177", "Come and see us."), [null, null, null, null]],
      ["one’s own notes, without a name", file("Phone: 418 555-0123", "City: Lévis"), [null, tel, null, "Lévis"]],
    ]) assert.deepEqual(answers(you, [content]), wanted, what);
  });

  it("of two people in the files, the request may say which", () => {
    assert.deepEqual(answers(blank("Pet’s name", "Name"), [NADIA], "My dog is called Rex"), ["Rex", "Nadia Fortin"]);
    assert.deepEqual(answers(blank("Nom de l’animal", "Nom"), [NADIA], "Mon chien s’appelle Rex"), ["Rex", "Nadia Fortin"]);
    const two = file("Name: Nadia Fortin", "Phone: 418 555-0123", "Name: Paul Tremblay", "City: Laval", "Phone: 418 555-0166");
    assert.deepEqual(answers(blank("Name", "Phone", "City"), [two], "My name is Paul Tremblay"), ["Paul Tremblay", "418 555-0166", "Laval"]);
    assert.deepEqual(answers(blank("Name", "Phone"), [NADIA], "My name is Paul Tremblay"), ["Paul Tremblay", null]);
    assert.deepEqual(answers(blank("Name", "Phone", "Email"), [file("Name: Nadia Fortin", "Phone: 418 555-0123"), file("Name: FORTIN, Nadia", "Email: nadia@example.org")])[2], "nadia@example.org", "one person, written in two ways");
  });
});

describe("the top of a CV", () => {
  const CV = ["Nadia Fortin", "8 Pine Road, Lévis, QC G6V 2B3", "418 555-0123 • nadia.fortin@example.org", "EXPERIENCE", "Clerk, City Hall, 2019–2024", "Phone: 418 555-0111", "EDUCATION", "Diploma, 2018"];
  const form = [`Full name: ${LINE}`, `Address: ${LINE}`, `Phone: ${LINE}`, `Email: ${LINE}`];

  it("says who it is without a label", () => {
    const all = ["Nadia Fortin", "8 Pine Road, Lévis, QC G6V 2B3", "418 555-0123", "nadia.fortin@example.org"];
    assert.deepEqual(answers(form, [file(...CV)]), all);
    assert.deepEqual(answers(form, [pdf(...CV)]), all);
    assert.deepEqual(answers(form, [file("Curriculum vitae", "Nadia Fortin", "8, chemin des Pins", "Lévis (Québec) G6V 2B3", "nadia.fortin@example.org", "FORMATION", "DEC, 2018", "COMPÉTENCES", "Anglais")]), ["Nadia Fortin", "8, chemin des Pins, Lévis (Québec) G6V 2B3", null, "nadia.fortin@example.org"]);
  });

  it("reads what has a label there, and leaves what a job says of itself", () => {
    const labelled = ["Nadia Fortin", "Cell: 418 555-0123 | Date of birth: 3 May 1980", "Experience", "Pine Bakery, Lévis", "Work phone: 418 555-0111", "City: Laval", "Education", "Diploma, 2018"];
    assert.deepEqual(answers([`Name: ${LINE}`, `Cell: ${LINE}`, `Date of birth: ${LINE}`, `Work phone: ${LINE}`, `City: ${LINE}`], [file(...labelled)]), ["Nadia Fortin", "418 555-0123", "3 May 1980", null, null]);
    const french = ["Nadia Fortin", "Cellulaire : 418 555-0123 | Date de naissance : 3 mai 1980", "Expérience", "Boulangerie des Pins, Lévis", "Ville : Laval", "Formation", "DEC, 2018"];
    assert.deepEqual(answers([`Nom : ${LINE}`, `Cellulaire : ${LINE}`, `Date de naissance : ${LINE}`, `Ville : ${LINE}`], [file(...french)]), ["Nadia Fortin", "418 555-0123", "3 mai 1980", null]);
  });

  it("a trade is no name, and a letter is no CV", () => {
    assert.deepEqual(answers(form, [file("Office Clerk", "Nadia Fortin", "418 555-0123", "SKILLS", "Typing", "LANGUAGES", "French")]), [null, null, "418 555-0123", null]);
    assert.deepEqual(answers(form, [file("Pine Bakery", "100 Main Street, Lévis, QC G6V 1A1", "418 555-0190 | info@pine.example", "Dear Nadia,", "We are happy to offer you the job.")]), [null, null, null, null]);
  });
});

describe("the request", () => {
  const names = ["permit form.docx", "my cv.pdf"];
  const wanted = (fact) => fact.known;

  it("is to fill in a form, said in many ways", () => {
    for (const request of ["Fill in this form", "Please fill out the form with my CV.", "Can you fill in this application using my resume?", "Hi! Could you complete this form for me with the info in my cv.pdf? Thanks", "Fill the blanks from these files", "I need to fill in this form, my email is nadia@example.org and my phone is 418 555-0123", "Fill permit form.docx with my cv.pdf", "Use my CV to fill in the form", "I would like this form filled in with my information", "Fill in as much of this form as possible", "Fill in what you can and leave the rest empty", "Put my information in this form", "Fill in this form. Name: Nadia Fortin, phone: 418 555-0123",
      "Remplis ce formulaire", "Peux-tu remplir la fiche d’inscription avec mon CV ?", "Complète la fiche avec mon CV", "J’aimerais remplir ce formulaire", "Pré-remplis ce formulaire avec mon CV", "Remplis ce formulaire autant que possible", "Remplis le plus de champs possible", "Bonjour, complétez ce formulaire à partir de ces documents, s’il vous plaît. Merci !", "Voici mon CV. Remplis le formulaire avec.", "Peux-tu m’aider à remplir ce formulaire ?", "Mets mes coordonnées dans cette fiche", "Remplissez les champs vides avec les renseignements de ma lettre", "Remplis ce formulaire. Je m’appelle Nadia Fortin et mon courriel est nadia@example.org"]) assert.equal(asksToFill(request, names, wanted)?.asked, true, request);
    assert.deepEqual(asksToFill("Fill in this form, my phone is 418 555-0123", names, wanted).said.map(({ key, value, source }) => [key, value, source]), [["phone", "418 555-0123", null]]);
  });

  it("is something else when it asks for more, or for another thing", () => {
    for (const request of ["Fill in this form and send it to the school", "Complete my letter", "Fill the glass with water", "How do I fill in this form?", "Write a form to fill in", "Finish this text", "Finish it", "Complete this", "Fill in this form in French", "Complete the sentence", "Is this form complete?", "Fill in this form with a made-up person", "Translate this form", "Use my CV to write a letter", "I need this form", "I need this form filled out and sent", "Write my name in this form", "Add a line to this form", "Write down the information in this form",
      "Comment remplir ce formulaire ?", "Termine ma phrase", "Termine-le", "Remplis ce formulaire et résume-le", "Complète mon texte avec une conclusion", "Complète ma phrase", "J’ai besoin de ce formulaire", "Fais un formulaire à remplir", "Écris le résumé dans une fiche"]) assert.notEqual(asksToFill(request, names, wanted)?.asked, true, request);
  });

  it("may be the answers alone", () => {
    const { asked, said } = asksToFill("Phone: 418 555-0123\nMy email is nadia@example.org. Thanks!", [], wanted);
    assert.deepEqual([asked, said.map(({ key, value }) => [key, value])], [false, [["phone", "418 555-0123"], ["email", "nadia@example.org"]]]);
    assert.equal(asksToFill("My phone is broken, what should I do?", [], wanted), null);
  });
});

describe("writing in the places", () => {
  it("keeps the words around, a space, and the look of the line", () => {
    assert.equal(filledText("Name:____ Town:____", [{ from: 5, to: 9, text: "Léo" }, { from: 15, to: 19, text: "Lévis" }]), "Name: Léo Town: Lévis");
    assert.equal(filledText("(____)", [{ from: 1, to: 5, text: "Léo" }]), "(Léo)");
    const runs = [{ text: "Name: ", bold: true }, { text: "____", underline: true }, { text: "__ ." }];
    assert.deepEqual(filledRuns(runs, [{ from: 6, to: 12, text: "Léo" }]), [{ text: "Name: ", bold: true }, { text: "Léo", underline: true }, { text: " ." }]);
    assert.deepEqual(filledRuns([{ text: "Name:" }], [{ from: 5, to: 5, text: "Léo" }]), [{ text: "Name: Léo" }]);
  });
});

describe("long and odd texts", () => {
  it("take no time", async () => {
    const bits = ["_ ", "__|", ". ", "…", "[a ", "(a ", "a: ", "click here ", "my a is ", "mon a est ", "\u2002", "12 ", "a@b.", "1 a, ", "Aa ", "☐ ", ", ", " | ", "first name ", "of the mother's "];
    const read = (bit) => {
      const long = bit.repeat(Math.ceil(20000 / bit.length));
      fieldsOf(blocks(long, [[long, ""], ["", long]]));
      match(fieldsOf(blocks(`Name: ${LINE}`)), facts([file("SKILLS", long, "LANGUAGES"), pdf(long, "SKILLS", "LANGUAGES")]), factsSaid(long));
      asksToFill(`fill in the form with ${long}`.slice(0, 1500), ["a.docx"], wanted => wanted.known);
      askedBy(long);
      dateLike(long, long);
    };
    await takesLess(4000, () => bits.forEach(read));
  });

  it("many fields and many facts too: four times more of both take less than ten times longer, not sixteen", async () => {
    const fill = (many) => {
      const each = Array.from({ length: many }, (_, i) => i);
      const all = answers(each.map((i) => `Question ${i}: ${LINE}`), [file(...each.map((i) => `Question ${i}: answer ${i}`))]);
      assert.deepEqual([all.length, all[7], all.at(-1)], [many, "answer 7", `answer ${many - 1}`]);
    };
    const [few, many] = [await least(() => fill(400), 0), await least(() => fill(1600), 0)];
    assert.ok(many < 10 * few, `${Math.round(many)} ms of processor time for 1,600, ${Math.round(few)} ms for 400`);
  });
});
