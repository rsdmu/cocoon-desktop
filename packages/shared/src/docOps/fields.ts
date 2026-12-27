import type { FormField } from "../formField.js";
import type { DocContent, DocOp, SourcePage } from "../workspace.js";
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

function holding({ was, ...field }: FormField, value: string): FormField {
  const file = was ?? field.value;
  return value === file ? { ...field, value } : { ...field, value, was: file };
}
const written = (field: FormField, value: string): FormField => holding(field, fitted(field, value));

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

const squeezed = (text: string): string => text.replace(/\s+/g, "");

/** The words of a page with the answer of one of its fields: in the place of the one before, else under the page when it is not to be read there. */
function withAnswer(text: string, field: FormField): string {
  const { type, label, value, was, boxes } = field;
  if (type === "check" || boxes) return !value ? text : `${text}\n${type === "check" ? `☒ ${label}` : label ? `${label}: ${value}` : value}`;
  const at = was && was.trim().length > 1 ? text.indexOf(was) : -1;
  if (at >= 0 && text.indexOf(was!, at + 1) < 0) return text.slice(0, at) + value + text.slice(at + was!.length);
  if (!value.trim() || (was === undefined && squeezed(text).includes(squeezed(value)))) return text;
  return `${text}\n${label ? `${label}: ${value}` : value}`;
}

/** The pages with the answers of their fields as they stand. A tick, and letters that the file does not draw, are not in the words of its pages. */
export function pagesNow({ pages, fields = [] }: Source): SourcePage[] {
  return fields.length ? pages.map((page) => ({ ...page, text: fields.filter((field) => field.page === page.number && field.type !== "signature").reduce(withAnswer, page.text) })) : pages;
}

/** An earlier copy of the same form, told as what was written in the one of now: « was » still says what the original holds. */
export function putBack(now: Source, earlier: Source): Source {
  const held = new Map((earlier.fields ?? []).map((field) => [field.id, field.value]));
  return { ...now, fields: (now.fields ?? []).map((field) => (held.has(field.id) ? holding(field, held.get(field.id)!) : field)) };
}
