import type { Attachment } from "@cocoon/shared";
import { GatewayError } from "../../ports.js";
import { attached, ofDoc, ofFile, type Given } from "../given.js";
import { Aborted, check, orStop, type Run } from "../run.js";
import { SAY, STEP } from "../words.js";
import { asksForInvoices } from "./ask.js";
import { invoicesIn, type Invoice } from "./read.js";
import { doubtsOf, invoiceSheet, moneyOf, onceEach, type Entry } from "./sheet.js";
import { INVOICES } from "./words.js";

/** Files read at the same time. Each has its own reader, and a picture takes memory. */
const LANES = 2;

/** Amounts that can be read in two ways are left to the person, on a line of their own. */
const isOne = (invoice: Invoice): boolean => Boolean(invoice.total || invoice.before || invoice.unsure.length);

/** What a file gives: its invoices, or a line that says why it gave none. Null when it is a sheet or slides: no invoice as one receives them. */
async function entriesOf(run: Run, given: Given): Promise<Entry[] | null> {
  const { locale } = run;
  const say = INVOICES[locale];
  const source = { sourcePath: given.sourcePath, fileName: given.name };
  const none = (why: string): Entry[] => [{ files: [given.name], from: { ...source, location: "", excerpt: given.name }, invoice: null, notes: [why] }];
  const step = run.live.step("read", STEP.reading(given.name));
  try {
    const { content } = await orStop(run.signal, given.load());
    run.live.mark(step, "done");
    if (content.kind === "sheet" || content.kind === "slides") return null;
    const found = invoicesIn(content, source, locale).filter(isOne);
    if (!found.length) return none(say.notInvoice);
    return found.map((invoice): Entry => {
      const first = invoice.total ?? invoice.before;
      const line = { files: [given.name], from: { ...source, location: first?.from.location ?? "", excerpt: given.name } };
      if (invoice.paper !== "offer") return { ...line, invoice, notes: doubtsOf(invoice, locale) };
      const { before: _before, total: _total, ...rest } = invoice;
      return { ...line, invoice: { ...rest, taxes: {} }, notes: [say.offer(first && moneyOf(invoice, locale)(first.value))] };
    });
  } catch (error) {
    if (error instanceof Aborted) throw error;
    run.live.mark(step, "failed");
    return none(error instanceof GatewayError ? error.words[locale] : say.notRead);
  }
}

/** Each file in its turn, a few at a time, and their lines in the order they were given. */
async function readAll(run: Run, all: readonly Given[]): Promise<Array<Entry[] | null>> {
  const out: Array<Entry[] | null> = [];
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < all.length) {
      const at = next;
      next += 1;
      out[at] = await entriesOf(run, all[at]!);
    }
  };
  await Promise.all(Array.from({ length: LANES }, lane));
  return out;
}

const uploadsOf = (files: readonly Attachment[]): string[] => files.flatMap((file) => (file.kind === "upload" ? [file.uploadId] : []));

/**
 * « Put these invoices in a sheet ». Code reads each one and names what it could not read or prove: no model is needed,
 * and none can invent an amount. False when the request is something else, or when no file is an invoice.
 */
export async function listInvoices(run: Run): Promise<boolean> {
  const { live, locale } = run;
  // A phone paired with one document makes no other.
  if (run.input.selection || run.device.scope.docId || !asksForInvoices(run.request)) return false;
  const { files, hidden } = attached(run);
  const given = files.length ? files.map((file) => ofFile(run, file)) : run.doc ? [ofDoc(run.doc, true)] : [];
  if (hidden || !given.length || given.some((one) => one === null)) return false;
  const steps = live.message.steps.length;
  const once = (given as Given[]).filter((one, i, all) => all.findIndex((other) => other.sourcePath === one.sourcePath) === i);
  const read = await readAll(run, once);
  check(run);
  const entries = read.flatMap((one) => one ?? []);
  if (read.includes(null) || !entries.some((entry) => entry.invoice)) {
    // The answer that comes instead reads the files again, and says so.
    live.message.steps.length = steps;
    return false;
  }
  const { lines, twice, perhaps } = onceEach(entries, locale);
  const { title } = INVOICES[locale];
  const doc = run.deps.docs.start(run.session.id, { kind: "sheet", content: { kind: "sheet", sheets: [invoiceSheet(lines, locale)] }, title, author: "cocoon", uploads: uploadsOf(files) });
  live.about(doc.id);
  live.note(`${SAY.wroteSheet(locale, title)} ${SAY.totalsAreFormulas(locale)}`);
  const pairs = (all: string[][]): string => all.map((names) => `- ${names.join(" + ")}`).join("\n");
  if (twice.length) live.note(`${SAY.givenTwice(locale)}\n${pairs(twice)}`);
  if (perhaps.length) live.note(`${SAY.perhapsTwice(locale)}\n${pairs(perhaps)}`);
  const unread = lines.filter((line) => !line.invoice);
  if (unread.length) live.note(`${SAY.noInvoice(locale)}\n${unread.map((line) => `- ${line.files[0]!}: ${line.notes[0]!}`).join("\n")}`);
  const open = lines.filter((line) => line.invoice && line.notes.length).length;
  if (open) live.note(SAY.linesToCheck(locale, String(open)));
  return true;
}
