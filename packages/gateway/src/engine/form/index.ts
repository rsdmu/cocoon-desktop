import type { Attachment, Block, CanvasDoc, Citation, DocContent } from "@cocoon/shared";
import { propose } from "../edit.js";
import { attached, ofDoc, ofFile, type Given } from "../given.js";
import { clip } from "../language.js";
import { openAttached } from "../opened.js";
import { Aborted, check, orStop, type Run } from "../run.js";
import type { Edit } from "../sheets.js";
import { SAY, STEP } from "../words.js";
import { asksToFill, mayAskToFill, maySayMore, type Filling } from "./ask.js";
import { filledRuns, filledText, type Answer } from "./blanks.js";
import { factsIn, type Fact } from "./facts.js";
import { fieldsOf, type Field, type Halves } from "./fields.js";
import { match, type Found, type Matched } from "./match.js";
import { fieldsOfPdf } from "./pdf.js";
import { PAGES_READ, printedFields, sayWhatToWrite } from "./printed.js";
import { roleOf } from "./whom.js";

interface Opened extends Given {
  file: Attachment | null;
  content: DocContent;
}

const blocksOf = (content: DocContent): Block[] => (content.kind === "text" ? content.blocks : content.kind === "email" ? content.email.blocks : []);
const asksIn = (content: DocContent, halves?: Halves): Field[] => (content.kind === "source" ? fieldsOfPdf(content.fields ?? []) : fieldsOf(blocksOf(content), halves));
/** « Phone: » alone may be a title: two of them do not make a form. */
const sureOf = (fields: readonly Field[]): number => fields.filter((field) => !field.loose).length;
const FEWEST = 2;
const MOST_NAMED = 15;

async function read(run: Run): Promise<Opened[] | null> {
  const { files, hidden } = attached(run);
  if (hidden) return null;
  const out: Opened[] = run.doc ? [{ ...ofDoc(run.doc, true, run.deps.docs), file: null, content: run.doc.content }] : [];
  for (const file of files) {
    const given = ofFile(run, file);
    if (!given) return null;
    if (out.some((one) => one.sourcePath === given.sourcePath)) continue;
    const step = run.live.step("read", STEP.reading(given.name));
    try {
      const { content } = await orStop(run.signal, given.load());
      out.push({ ...given, file, content });
      run.live.mark(step, "done");
    } catch (error) {
      if (error instanceof Aborted) throw error;
      run.live.mark(step, "failed");
      return null;
    }
  }
  return out;
}

/** « Phone (Emergency contact) »: whom it is about, when its own words do not say it. */
function whose({ personal, part, label, about }: Field): string {
  const title = about || (roleOf(part) && !roleOf(label) ? part : "");
  return title && !personal ? ` (${clip(title, 40)})` : "";
}

/** The names of the fields, as the form writes them, in one line. */
function listed(run: Run, fields: readonly Field[], more: (field: Field) => string = () => ""): string {
  const names = [...new Set(fields.filter((field) => field.label && !field.loose).map((field) => clip(field.label, 60).replace(/[.;]+$/, "") + whose(field) + more(field)))];
  const rest = names.length - MOST_NAMED;
  return [...names.slice(0, MOST_NAMED), ...(rest > 0 ? [SAY.andMore(run.locale, String(rest))] : [])].join(", ");
}

/** One change for each field of a PDF. */
const pdfEdits = (run: Run, found: ReadonlyMap<Field, Found>): Edit[] =>
  [...found].map(([field, { value, label, sources }]) => {
    const title = whose(field);
    return { op: { op: "set_fields", fields: [{ id: field.blockId, value }], ...(title || label ? { beside: (label ?? field.label) + title } : {}) }, ...(sources.length ? { sources } : { reason: SAY.youSaid(run.locale) }) };
  });

/** One change for each paragraph and for each cell, with the places its answers were read at. */
function editsOf(run: Run, blocks: readonly Block[], found: ReadonlyMap<Field, Found>): Edit[] {
  const all = [...found];
  // « Name: ____ | Phone: ____ »: cells that hold their own label are shown by their row, and a row is one change.
  const whole = new Set(all.flatMap(([{ blockId, cell, beside }]) => (cell && !beside ? [`${blockId} ${cell.row}`] : [])));
  const groups = new Map<string, Array<[Field, Found]>>();
  for (const [field, answer] of all) {
    const row = `${field.blockId} ${field.cell?.row}`;
    const key = !field.cell ? field.blockId : whole.has(row) ? row : `${row}:${field.cell.col}`;
    groups.set(key, [...(groups.get(key) ?? []), [field, answer]]);
  }
  // Another blank of the same paragraph may have an answer that waits: the new change holds both.
  const waiting = (id: string): Citation[] => (run.waiting?.edits ?? []).flatMap(({ edit: { op, sources } }) => (op.op === "replace_block" && op.blockId === id ? sources ?? [] : []));
  return [...groups.values()].flatMap((answers): Edit[] => {
    const { blockId } = answers[0]![0];
    const block = blocks.find((one) => one.id === blockId);
    if (!block || block.type === "image") return [];
    const put = (some: typeof answers): Answer[] => some.map(([field, { value }]) => ({ from: field.from, to: field.to, text: value }));
    const sources = [...waiting(blockId), ...answers.flatMap(([, one]) => one.sources)];
    const about = { ...(sources.length ? { sources } : {}), ...(answers.some(([, one]) => !one.sources.length) ? { reason: SAY.youSaid(run.locale) } : {}) };
    if (block.type !== "table") return [{ op: { op: "replace_block", blockId, block: { ...block, runs: filledRuns(block.runs, put(answers)) } }, ...about }];
    const grid = [block.headers, ...block.rows];
    const cells = [...new Map(answers.map(([{ cell }]) => [cell!.col, cell!])).values()].map((cell) => ({ ...cell, text: filledText(grid[cell.row]![cell.col]!, put(answers.filter(([field]) => field.cell!.col === cell.col))) }));
    const beside = answers.every(([field]) => field.beside) ? answers[0]![0].beside : undefined;
    return [{ op: { op: "set_table_cells", blockId, cells, ...(beside ? { beside } : {}) }, ...about }];
  });
}

function notesOf(run: Run, fields: readonly Field[], { found, several, unfit, missing, used }: Matched, searched: boolean, said: readonly Fact[], printed: boolean): string[] {
  const { locale } = run;
  const say = (words: string, text: (words: string) => string): string[] => (words ? [text(words)] : []);
  const both = (values: readonly string[]): string => ` (${values.slice(0, 3).map((value) => clip(value, 40)).join(" / ")}${values.length > 3 ? " / …" : ""})`;
  const unused = said.filter((fact) => !used.has(fact));
  return [
    ...say(unused.map(({ label, value }) => `${clip(label, 40)} (${clip(value, 40)})`).join(", "), (words) => SAY.noPlace(locale, words)),
    ...say(listed(run, [...several.keys()], (field) => both(several.get(field)!)), (words) => SAY.several(locale, words)),
    ...say(listed(run, [...unfit.keys()], (field) => ` (${clip(unfit.get(field)!, 40)})`), (words) => SAY.unfit(locale, words)),
    ...say(listed(run, missing), (words) => (found.size || several.size || unfit.size || searched ? (printed ? SAY.noAnswer : SAY.notFound)(locale, words) : SAY.formAsks(locale, words))),
    ...say(listed(run, fields.filter((field) => field.personal)), (words) => SAY.personal(locale, words)),
  ];
}

/** Something one can write in: a text, or a PDF with fields. */
const isOpen = (doc: CanvasDoc | null): doc is CanvasDoc => doc?.content.kind === "text" || doc?.content.kind === "email" || (doc?.content.kind === "source" && !!doc.content.fields);

/** The form, what it asks, and the files that may hold the answers. `printed`: a PDF without fields, that nobody can type in. */
interface Chosen {
  asks: Field[];
  others: Opened[];
  printed: boolean;
}

/** What was read, and which of them is the form: the one with the most to write in. */
async function formAmong(run: Run): Promise<Chosen | null> {
  const { live } = run;
  const first = live.message.steps.length;
  const opened = await read(run);
  // A phone paired with one document opens no other, and what comes from a service is no document to write in.
  const can = ({ file }: Opened): boolean => !file || ((file.kind === "file" || file.kind === "upload") && !run.device.scope.docId);
  if (!opened) return null;
  const isForm = (asks: Field[]): boolean => sureOf(asks) >= FEWEST;
  let asked = opened.map((one) => (can(one) ? asksIn(one.content) : []));
  const printed = !asked.some(isForm);
  if (printed) asked = await Promise.all(opened.map((one) => (can(one) && one.content.kind === "source" && !one.content.fields?.some(({ type }) => type === "text") ? printedFields(run, one) : [])));
  const asks = asked.reduce((best, one) => (sureOf(one) > sureOf(best) ? one : best), []);
  const names = attached(run).files.map((file) => file.name);
  if (!isForm(asks) || !asking(run, names, asks)) return null;
  const form = opened[asked.indexOf(asks)]!;
  if (form.file) {
    // It was read a moment ago: one line says so.
    live.message.steps.splice(first + opened.filter((one) => one.file).indexOf(form), 1);
    if (!(await openAttached(run, form.file))) return null;
  }
  return { asks, others: opened.filter((one) => one !== form), printed };
}

/** What the request asks of this form; null when it says something that is not for a form. */
function asking(run: Run, names: readonly string[], fields: readonly Field[]): Filling | null {
  const keys = new Set(fields.map((field) => field.asked?.key));
  return asksToFill(run.request, names, (fact) => fact.known || keys.has(fact.key));
}

function fill(run: Run, doc: CanvasDoc, fields: readonly Field[], matched: Matched, searched: boolean, said: readonly Fact[], printed = false): void {
  if (printed) {
    run.live.about(doc.id);
    const left = new Set(sayWhatToWrite(run, fields, matched.found, whose));
    // A printed line may be no blank: only what code knows how to ask is named as empty.
    const notes = notesOf(run, fields, { ...matched, missing: matched.missing.filter((field) => field.asked?.known && left.has(field)) }, searched, said, printed);
    for (const note of notes.length || matched.found.size ? notes : [SAY.noLabels(run.locale)]) run.live.note(note);
    if (doc.content.kind === "source" && doc.content.pages.length > PAGES_READ) run.live.note(SAY.pagesRead(run.locale, String(PAGES_READ)));
    return;
  }
  const notes = notesOf(run, fields, matched, searched, said, printed);
  propose(run, doc, doc.content.kind === "source" ? pdfEdits(run, matched.found) : editsOf(run, blocksOf(doc.content), matched.found), notes.length || matched.found.size ? notes : [SAY.noLabels(run.locale)]);
}

const fieldsIn = (run: Run, doc: CanvasDoc): Field[] => asksIn(doc.content, run.deps.docs.halves(doc.id));

/** « My phone is 514 555-0199 », when the open form asks for a phone. Each answer has its place, or it is no answer to a form. */
function fillMore(run: Run): boolean {
  if (!isOpen(run.doc) || run.input.attachments?.length) return false;
  const fields = fieldsIn(run, run.doc);
  const said = asking(run, [], fields)?.said ?? [];
  const matched = match(fields, [], said);
  if (!said.length || !said.every((fact) => matched.used.has(fact))) return false;
  run.live.mark(run.live.step("think", STEP.filling(run.doc.title)), "done");
  fill(run, run.doc, fields, matched, true, said);
  return true;
}

/**
 * « Fill in this form with my CV ». Code finds the blanks and the answers that the files say in so many words; each is a
 * change to accept, with its place. What is not found is left empty and named, and what only the person can say is left
 * to them. False when the request is something else, or when no file is a form that can be written in.
 */
export async function fillForm(run: Run): Promise<boolean> {
  const { live, locale, request } = run;
  // Words were chosen on the page: it is about them.
  if (run.input.selection) return false;
  if (!mayAskToFill(request)) return maySayMore(request) && fillMore(run);
  const { files } = attached(run);
  // Nothing is read before the request is understood; the answers it gives are looked at once the form is known.
  if ((!run.doc && !files.length) || !asksToFill(request, files.map((file) => file.name), () => true)?.asked) return false;
  const steps = live.message.steps.length;
  const chosen = await formAmong(run);
  if (!chosen || !run.doc || (!chosen.printed && !isOpen(run.doc))) {
    // The answer that comes instead reads the files again, and says so.
    live.message.steps.length = steps;
    return false;
  }
  const { doc } = run;
  const step = live.step("think", STEP.filling(doc.title));
  await new Promise((resolve) => setImmediate(resolve));
  const fields = chosen.printed ? chosen.asks : fieldsIn(run, doc);
  const facts = chosen.others.flatMap((one): Fact[] => factsIn(one.content, { sourcePath: one.sourcePath, fileName: one.name }, locale));
  const said = asking(run, files.map((file) => file.name), fields)?.said ?? [];
  const matched = match(fields, facts, said);
  check(run);
  live.mark(step, "done");
  fill(run, doc, fields, matched, chosen.others.length > 0, said, chosen.printed);
  return true;
}
