// A form as the page reader gives it, and what each of its fields gets from a file.
import { p } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { factsIn } = await load("gateway/engine/form/facts.js");
const { match } = await load("gateway/engine/form/match.js");
const { asField } = await load("gateway/engine/form/part.js");
const { fieldsOfPdf } = await load("gateway/engine/form/pdf.js");

/** « # Title » starts a part of the form; a list is a field that says more than its label. */
export function formOf(...lines) {
  let title = "";
  return lines.flatMap((line, i) => {
    if (typeof line === "string" && line.startsWith("# ")) return (title = line.slice(2)), [];
    const [label, more = {}] = [line].flat();
    return [asField({ id: `f${i}`, page: 1, box: [0.1, 0.1, 0.2, 0.02], type: "text", value: "", label, title, ...more })];
  });
}
/** What each field gets: its answer, or null. */
export function answers(form, lines) {
  const facts = factsIn({ kind: "text", blocks: lines.map((line, i) => (line.startsWith("# ") ? { ...p(`b${i}`, line.slice(2)), type: "heading", level: 2 } : p(`b${i}`, line))) }, { sourcePath: "/ok/me.docx", fileName: "me.docx" }, "en");
  const { found } = match(fieldsOfPdf(form), facts, []);
  const got = new Map([...found].map(([field, { value }]) => [field.blockId, value]));
  return form.map(({ id }) => got.get(id) ?? null);
}
/** What is said to be left: not found in the files, or too long for its box. */
export function left(form, lines) {
  const { missing, unfit } = match(fieldsOfPdf(form), factsIn({ kind: "text", blocks: lines.map((line, i) => p(`b${i}`, line)) }, { sourcePath: "/ok/me.docx", fileName: "me.docx" }, "en"), []);
  return [...missing, ...unfit.keys()].map(({ blockId }) => blockId);
}
export const NADIA = ["First name: Nadia", "Last name: Fortin", "Date of birth: 3 May 1980", "Address: 8 Pine Road, Lévis, QC G6V 2B3", "Phone: 418 555-0123", "Work phone: 418 555-0177"];
export const ZOE = ["# Child", "First name: Zoé", "Last name: Haddad", "Date of birth: 14 June 2017"];
export const OMAR = ["# Father", "First name: Omar", "Last name: Haddad", "Phone: 418 555-0166"];
export const LUC = ["# Spouse", "First name: Luc", "Last name: Baril", "Date of birth: 9 July 1979", "Phone: 418 555-0199"];
