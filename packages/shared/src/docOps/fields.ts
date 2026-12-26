import type { FormField } from "../formField.js";
import type { DocContent, DocOp } from "../workspace.js";
import { DocOpError } from "./error.js";

export type FieldsOp = Extract<DocOp, { op: "set_fields" }>;
type Source = Extract<DocContent, { kind: "source" }>;

const byId = (content: Source, op: FieldsOp): Map<string, FormField> => {
  const all = new Map((content.fields ?? []).map((field) => [field.id, field]));
  for (const { id } of op.fields) if (!all.has(id)) throw new DocOpError("not_found", `No field has the id ${id}`);
  return all;
};

/** What the field holds once this is written: a line only where there is one, one of its options, never a signature. */
function fitted(field: FormField, value: string): string {
  const { type, options = [], boxes, lines, most, locked } = field;
  const file = field.was ?? field.value;
  if (locked || type === "signature") throw new DocOpError("locked", `The field ${field.id} is not to be written`);
  // The file may hold what its own rules would not take: that can always be put back.
  if (value === file) return value;
  if (type === "check" && value !== "" && value !== "on") throw new DocOpError("invalid", `Not a tick: ${value}`);
  // Buttons turn from one to another; none of them can be let go again.
  if (type === "choice" && !options.includes(value) && (value !== "" || (boxes && file !== ""))) throw new DocOpError("invalid", `Not an option: ${value}`);
  if (type !== "text") return value;
  const text = lines ? value.replace(/\r\n?/g, "\n") : value.replace(/\s*[\r\n]+\s*/g, " ");
  if (most && text.length > most) throw new DocOpError("too_large", `The field ${field.id} holds ${most} letters`);
  return text;
}

function written(field: FormField, value: string): FormField {
  const { was, ...now } = field;
  const file = was ?? field.value;
  const next = fitted(field, value);
  return next === file ? { ...now, value: next } : { ...now, value: next, was: file };
}

export function withFields(content: Source, op: FieldsOp): Source {
  byId(content, op);
  const values = new Map(op.fields.map(({ id, value }) => [id, value]));
  return { ...content, fields: content.fields!.map((field) => (values.has(field.id) ? written(field, values.get(field.id)!) : field)) };
}

const shown = (field: FormField): string => (field.type === "check" ? (field.value === "on" ? "☒" : "☐") : field.value);

/** « Phone | », then « Phone | 418 555-0123 »: the words of the form, and none of ours. */
export function describeFields(content: Source, op: FieldsOp): { before: string; after: string } {
  const all = byId(content, op);
  const said = (field: FormField): string => `${op.beside ?? field.label} | ${shown(field)}`.trim();
  const touched = op.fields.map(({ id, value }) => ({ field: all.get(id)!, value }));
  return {
    before: touched.map(({ field }) => said(field)).join("\n"),
    after: touched.map(({ field, value }) => said(written(field, value))).join("\n"),
  };
}

/** The values as they stand; null when one of the fields is not there. */
export function fieldValues(content: DocContent, op: FieldsOp): string[] | null {
  if (content.kind !== "source") return null;
  const all = new Map((content.fields ?? []).map((field) => [field.id, field]));
  const now = op.fields.map(({ id }) => all.get(id));
  return now.every((field) => field !== undefined) ? now.map(({ value }) => value) : null;
}
