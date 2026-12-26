import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
    assert.deepEqual(fieldsOf(blocks([["", "Home", "Work"], ["Phone", "", ""]])).map((field) => field.asks), ["Home Phone", "Work Phone"]);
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

describe("the top of a CV", () => {
  const CV = ["Nadia Fortin", "8 Pine Road, Lévis, QC G6V 2B3", "418 555-0123 • nadia.fortin@example.org", "EXPERIENCE", "Clerk, City Hall, 2019–2024", "Phone: 418 555-0111", "EDUCATION", "Diploma, 2018"];
  const form = [`Full name: ${LINE}`, `Address: ${LINE}`, `Phone: ${LINE}`, `Email: ${LINE}`];

  it("says who it is without a label", () => {
    const all = ["Nadia Fortin", "8 Pine Road, Lévis, QC G6V 2B3", "418 555-0123", "nadia.fortin@example.org"];
    assert.deepEqual(answers(form, [file(...CV)]), all);
    assert.deepEqual(answers(form, [pdf(...CV)]), all);
    assert.deepEqual(answers(form, [file("Curriculum vitae", "Nadia Fortin", "8, chemin des Pins", "Lévis (Québec) G6V 2B3", "nadia.fortin@example.org", "FORMATION", "DEC, 2018", "COMPÉTENCES", "Anglais")]), ["Nadia Fortin", "8, chemin des Pins, Lévis (Québec) G6V 2B3", null, "nadia.fortin@example.org"]);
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
    for (const request of ["Fill in this form", "Please fill out the form with my CV.", "Can you fill in this application using my resume?", "Hi! Could you complete this form for me with the info in my cv.pdf? Thanks", "Fill the blanks from these files", "I need to fill in this form, my email is nadia@example.org and my phone is 418 555-0123", "Fill permit form.docx with my cv.pdf", "Use my CV to fill in the form", "Fill in what you can and leave the rest empty", "Put my information in this form", "Fill in this form. Name: Nadia Fortin, phone: 418 555-0123",
      "Remplis ce formulaire", "Peux-tu remplir la fiche d’inscription avec mon CV ?", "Bonjour, complétez ce formulaire à partir de ces documents, s’il vous plaît. Merci !", "Voici mon CV. Remplis le formulaire avec.", "Peux-tu m’aider à remplir ce formulaire ?", "Mets mes coordonnées dans cette fiche", "Remplissez les champs vides avec les renseignements de ma lettre", "Remplis ce formulaire. Je m’appelle Nadia Fortin et mon courriel est nadia@example.org"]) assert.equal(asksToFill(request, names, wanted)?.asked, true, request);
    assert.deepEqual(asksToFill("Fill in this form, my phone is 418 555-0123", names, wanted).said.map(({ key, value, source }) => [key, value, source]), [["phone", "418 555-0123", null]]);
  });

  it("is something else when it asks for more, or for another thing", () => {
    for (const request of ["Fill in this form and send it to the school", "Complete my letter", "Fill the glass with water", "How do I fill in this form?", "Write a form to fill in", "Finish this text", "Finish it", "Complete this", "Fill in this form in French", "Complete the sentence", "Is this form complete?", "Fill in this form with a made-up person", "Translate this form", "Use my CV to write a letter", "Write my name in this form", "Add a line to this form", "Write down the information in this form",
      "Comment remplir ce formulaire ?", "Termine ma phrase", "Termine-le", "Remplis ce formulaire et résume-le", "Complète mon texte avec une conclusion", "Fais un formulaire à remplir", "Écris le résumé dans une fiche"]) assert.notEqual(asksToFill(request, names, wanted)?.asked, true, request);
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
  it("take no time", () => {
    const bits = ["_ ", "__|", ". ", "…", "[a ", "(a ", "a: ", "click here ", "my a is ", "mon a est ", "\u2002", "12 ", "a@b.", "1 a, ", "Aa ", "☐ ", ", ", " | ", "first name ", "of the mother's "];
    const from = performance.now();
    for (const bit of bits) {
      const long = bit.repeat(Math.ceil(20000 / bit.length));
      fieldsOf(blocks(long, [[long, ""], ["", long]]));
      match(fieldsOf(blocks(`Name: ${LINE}`)), facts([file("SKILLS", long, "LANGUAGES"), pdf(long, "SKILLS", "LANGUAGES")]), factsSaid(long));
      asksToFill(`fill in the form with ${long}`.slice(0, 1500), ["a.docx"], wanted => wanted.known);
      askedBy(long);
      dateLike(long, long);
    }
    const spent = performance.now() - from;
    assert.ok(spent < 4000, `${Math.round(spent)} ms`);
  });

  it("many fields and many facts too", () => {
    const rows = Array.from({ length: 1500 }, (_, i) => `Question ${i}: ${LINE}`);
    const said = Array.from({ length: 1500 }, (_, i) => `Question ${i}: answer ${i}`);
    const from = performance.now();
    const all = answers(rows, [file(...said)]);
    const spent = performance.now() - from;
    assert.deepEqual([all.length, all[7], all.at(-1)], [1500, "answer 7", "answer 1499"]);
    assert.ok(spent < 3000, `${Math.round(spent)} ms`);
  });
});
