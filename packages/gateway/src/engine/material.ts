import {
  blockText,
  pagesNow,
  type Attachment,
  type CanvasDoc,
  type ChatMessage,
  type Citation,
  type DocContent,
  type LocaleCode,
} from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { choose, passagesOf, type Passage, type Source } from "./context.js";
import { figuresOf } from "./figures.js";
import { addressesIn } from "./addresses.js";
import { needsFiles, needsReading, isAbout, standsAlone } from "./filesBefore.js";
import { fold, keywords, startsOf } from "./language.js";
import { askedOfModel, Aborted, check, orStop, teller, type Run } from "./run.js";
import { isEmpty, sheetPassages } from "./sheets.js";
import { SAY, STEP } from "./words.js";

export interface Material {
  sources: Source[];
  /** What could not be read, said to the person as it is. */
  problems: string[];
}

const place = (locale: LocaleCode) => ({
  paragraph: (n: number) => (locale === "fr" ? `paragraphe ${n}` : `paragraph ${n}`),
  page: (n: number) => `page ${n}`,
  slide: (n: number) => (locale === "fr" ? `diapositive ${n}` : `slide ${n}`),
});

function passagesOfContent(content: DocContent, base: { sourcePath: string; fileName: string }, locale: LocaleCode, figures = false): Passage[] {
  const at = place(locale);
  switch (content.kind) {
    case "sheet":
      return [...(figures ? figuresOf(content.sheets, base, locale) : []), ...sheetPassages(content.sheets, base)];
    case "source":
      return pagesNow(content).flatMap((page) => passagesOf(page.text, base, () => at.page(page.number)));
    case "slides":
      return content.slides.flatMap((slide, i) => {
        const table = slide.table ? [slide.table.headers, ...slide.table.rows].map((r) => r.join(" | ")) : [];
        const text = [slide.title, ...slide.bullets, ...(slide.bulletsRight ?? []), ...table, slide.notes].filter(Boolean).join("\n");
        return passagesOf(text, base, () => at.slide(i + 1));
      });
    case "email": {
      const { email } = content;
      const head = [email.subject, email.to.join(", ")].filter(Boolean).join("\n");
      const reply = email.replyTo;
      const before = reply ? passagesOf([reply.from, reply.subject, reply.date, reply.text].filter(Boolean).join("\n"), base, () => reply.subject || "message") : [];
      return [...before, ...passagesOf([head, ...email.blocks.map(blockText)].filter(Boolean).join("\n\n"), base, at.paragraph)];
    }
    case "text":
      return passagesOf(content.blocks.map(blockText).filter((t) => t.trim()).join("\n\n"), base, at.paragraph);
  }
}

/** It holds a thing that no passage shows: a picture without words, a chart, a cell far down, a scan, what the opener left out. */
function holdsMore({ content, warnings }: CanvasDoc): boolean {
  if (warnings.length) return true;
  switch (content.kind) {
    case "text":
      return content.blocks.some((block) => block.type === "image");
    case "sheet":
      return content.sheets.some((sheet) => sheet.charts.length || sheet.rows.some((row) => row.some((cell) => !isEmpty(cell))));
    case "slides":
      return content.slides.some((slide) => slide.chart);
    case "email":
      return content.email.blocks.some((block) => block.type === "image");
    case "source":
      return true;
  }
}

export function docSource(doc: CanvasDoc, locale: LocaleCode, figures = false): Source {
  const passages = passagesOfContent(doc.content, { sourcePath: doc.sourcePath ?? `doc:${doc.id}`, fileName: doc.title }, locale, figures);
  return { name: doc.title, passages, blank: !passages.length && !holdsMore(doc), ...(doc.content.kind === "sheet" ? { table: true } : {}) };
}

/** The places given by the reader of the file when they cover it; else paragraphs counted here. */
function fromExtract(found: { text: string; citations: Citation[] }, base: { sourcePath: string; fileName: string }, locale: LocaleCode): Passage[] {
  const cited = found.citations.filter((c) => c.excerpt.trim());
  const covered = cited.reduce((n, c) => n + c.excerpt.length, 0);
  if (cited.length && covered >= found.text.length * 0.6) return cited.map((c) => ({ text: c.excerpt, citation: { ...c, fileName: c.fileName || base.fileName } }));
  return passagesOf(found.text, base, place(locale).paragraph);
}

function problem(run: Run, name: string, error: unknown, searched: boolean): string {
  // A search says itself which files it could not read.
  if (searched && error instanceof GatewayError && error.code === "unsupported") return error.words[run.locale];
  if (error instanceof GatewayError && error.code === "not_allowed") return SAY.notAllowed(run.locale, name);
  if (error instanceof GatewayError && (error.code === "connector_off" || error.code === "not_signed_in")) return SAY.connectorOff(run.locale, name);
  return SAY.unread(run.locale, name);
}

async function read(run: Run, attachment: Attachment, figures: boolean): Promise<Source[]> {
  const { files, grants, docs, connectors } = run.deps;
  switch (attachment.kind) {
    case "file": {
      const real = grants.assert(attachment.path, "read");
      const base = { sourcePath: real, fileName: attachment.name };
      const isTable = /\.(?:xlsx|xlsm|csv)$/i.test(real);
      if (figures && isTable) return [{ name: attachment.name, passages: passagesOfContent((await files.open(real)).content, base, run.locale, figures), table: true }];
      return [{ name: attachment.name, passages: fromExtract(await files.extract(real), base, run.locale), ...(isTable ? { table: true } : {}) }];
    }
    case "upload": {
      const { name, bytes } = docs.getUpload(attachment.uploadId, run.session.id);
      const opened = await files.openUpload(name, bytes);
      return [{ name, passages: passagesOfContent(opened.content, { sourcePath: `upload:${attachment.uploadId}`, fileName: name }, run.locale, figures), ...(opened.content.kind === "sheet" ? { table: true } : {}) }];
    }
    case "doc":
      // The open one with the changes that wait, as the rest of the request sees it.
      return [docSource(run.doc?.id === attachment.docId ? run.doc : docs.get(attachment.docId), run.locale, figures)];
    case "folder": {
      const real = grants.assert(attachment.path, "read");
      return search(run, [real]);
    }
    case "connector": {
      const found = await connectors.read(attachment, run.signal);
      return [{ name: attachment.name, passages: fromExtract(found, { sourcePath: `${attachment.connectorId}:${attachment.itemId ?? ""}`, fileName: attachment.name }, run.locale) }];
    }
  }
}

/** An older question asked again knows nothing of what came after it. */
const messagesBefore = (run: Run): ChatMessage[] => run.session.messages.slice(0, run.session.messages.findIndex((m) => m.id === run.live.message.id));

const NAMED = 5;
async function search(run: Run, folders: string[]): Promise<Source[]> {
  const { message } = run.live;
  const found = await run.deps.files.searchFolders(keywords(run.request).flatMap(startsOf).join(" ") || run.request, folders, (left, unread) => {
    if (left) message.filesLeft = (message.filesLeft ?? 0) + left;
    const told = messagesBefore(run).flatMap(({ filesUnread }) => filesUnread ?? []);
    run.unread = new Set([...(run.unread ?? []), ...unread]);
    const fresh = [...run.unread].filter((name) => !told.some(({ names }) => names.includes(name)));
    // Those that were only counted were told too.
    if (fresh.length > Math.max(0, ...told.map(({ more }) => more))) message.filesUnread = { names: fresh.slice(0, NAMED), more: Math.max(0, fresh.length - NAMED) };
  });
  const byFile = new Map<string, Source>();
  for (const citation of found.slice(0, 60)) {
    if (!citation.excerpt.trim()) continue;
    const source = byFile.get(citation.sourcePath) ?? { name: citation.fileName, passages: [] };
    source.passages.push({ text: citation.excerpt, citation });
    byFile.set(citation.sourcePath, source);
  }
  return [...byFile.values()];
}

const KEPT_FILES = 5;

interface Kept {
  file: Attachment;
  /** What is known of it without asking a connected account or searching a folder again. */
  text: string;
  sources: Source[] | null;
}

async function keep(run: Run, file: Attachment, answer: ChatMessage | undefined, figures: boolean): Promise<Kept> {
  if (file.kind === "connector" || file.kind === "folder") return { file, text: [file.name, answer?.text ?? "", ...(answer?.citations ?? []).map((c) => c.excerpt)].join("\n"), sources: null };
  try {
    const sources = await orStop(run.signal, read(run, file, figures));
    return { file, text: sources.flatMap((s) => [s.name, ...s.passages.map((p) => p.text)]).join("\n"), sources };
  } catch (error) {
    if (error instanceof Aborted) throw error;
    // It is read again, as a step that fails, only when the request needs it.
    return { file, text: file.name, sources: null };
  }
}

/** What the model sees of the files to decide, in tokens: their beginning, and what is closest to the request. */
const GLIMPSE = 260;
/** The model is seldom in doubt, and rather leaves a file aside: a small lean to the file is enough to read it. */
const LEANS = 0.2;

/** « And in December? » is about the files of before; « write to my sister » is not. */
async function isAboutThem(run: Run, kept: Kept[], asked: string): Promise<boolean> {
  const open = run.doc ? docSource(run.doc, run.locale).passages.map((p) => p.text).join("\n") : null;
  const files = kept.map((one) => one.text).join("\n");
  if (standsAlone(run.request, [files, open, asked].join("\n"))) return false;
  const byWords = (): boolean => isAbout(run.request, files, open);
  const model = await teller(run);
  if (!model) return byWords();
  const lines = files.split("\n").filter((line) => line.trim());
  const shown = choose(lines, run.request, GLIMPSE).keep.map((i) => lines[i]).join("\n");
  const lean = await orStop(run.signal, needsFiles(model, { files: shown, asked, draft: open, request: run.request }, run.signal).catch(() => null));
  check(run);
  return lean === null ? byWords() : lean > LEANS;
}

/**
 * What the person attached before in this conversation, the last first. Not when a file is open on the left: that
 * one is what is spoken of.
 */
async function attachedBefore(run: Run, figures: boolean): Promise<Kept[]> {
  if (run.doc && run.doc.origin !== "draft") return [];
  const messages = messagesBefore(run);
  const found = new Map<string, { file: Attachment; answer: ChatMessage | undefined }>();
  for (const [i, message] of [...messages.entries()].toReversed()) {
    for (const file of message.attachments) {
      // A phone reads what was sent to the conversation, never a path of the computer.
      if (found.size >= KEPT_FILES || (run.device.kind === "phone" && file.kind !== "upload")) continue;
      found.set(JSON.stringify(file), { file, answer: messages[i + 1] });
    }
  }
  // « Now in Spanish » is about the answer above: with the file beside it, the model translates the file.
  if (!found.size || !needsReading(run.request) || askedOfModel(run) !== run.request) return [];
  const kept = await Promise.all([...found.values()].map(({ file, answer }) => keep(run, file, answer, figures)));
  const asked = messages.slice(0, -1).findLast((message) => message.role === "user")?.text ?? "";
  return (await isAboutThem(run, kept, asked)) ? kept : [];
}

/**
 * Each thing read is a step the person sees; a refusal is a failed step and a plain sentence.
 * With « figures », what the tables add up to comes before them.
 */
export async function gather(run: Run, options: { doc?: boolean; folders?: boolean; figures?: boolean } = {}): Promise<Material> {
  const figures = options.figures ?? false;
  const tasks: Array<{ name: string; kind: "read" | "search" | "connector"; label: ReturnType<typeof STEP.reading>; work: () => Promise<Source[]> }> = [];
  const own = run.input.attachments ?? [];
  const kept = own.length || options.folders ? [] : await attachedBefore(run, figures);
  const out: Material = { sources: [], problems: [] };
  const attachments = own.length ? own : kept.map((one) => one.file);
  if (options.doc && run.doc && !attachments.some((a) => a.kind === "doc" && a.docId === run.doc!.id)) {
    const doc = run.doc;
    tasks.push({ name: doc.title, kind: "read", label: STEP.reading(doc.title), work: async () => [docSource(doc, run.locale, figures)] });
  }
  for (const a of attachments) {
    const kind = a.kind === "folder" ? "search" : a.kind === "connector" ? "connector" : "read";
    const label = kind === "search" ? STEP.searching(a.name) : kind === "connector" ? STEP.connector(a.name) : STEP.reading(a.name);
    tasks.push({ name: a.name, kind, label, work: async () => kept.find((one) => one.file === a)?.sources ?? read(run, a, figures) });
  }
  if (options.folders && !attachments.length) {
    const folders = run.deps.grants.list().filter((g) => g.kind === "directory");
    if (!folders.length) out.problems.push(SAY.noFolder(run.locale));
    else {
      const names = folders.map((f) => f.path.split(/[\\/]/).filter(Boolean).pop() ?? f.path).slice(0, 3).join(", ");
      tasks.push({ name: names, kind: "search", label: STEP.searching(names), work: () => search(run, folders.map((f) => f.path)) });
    }
  }
  for (const task of tasks) {
    check(run);
    const step = run.live.step(task.kind, task.label);
    try {
      const sources = await orStop(run.signal, task.work());
      const found = sources.filter((s) => s.passages.length);
      const blank = sources.some((s) => s.blank);
      if (!found.length) out.problems.push(task.kind === "search" ? SAY.nothingFound(run.locale) : (blank ? SAY.blank : SAY.unread)(run.locale, task.name));
      out.sources.push(...found);
      run.live.mark(step, found.length || blank || task.kind === "search" ? "done" : "failed");
    } catch (error) {
      if (error instanceof Aborted) throw error;
      const sentence = problem(run, task.name, error, task.kind === "search");
      out.problems.push(sentence);
      run.live.mark(step, "failed", sentence);
    }
  }
  return given(run, out.sources, out.problems);
}

/** What the model is given to read, kept to tell later what came from the memory. */
export function given(run: Run, sources: Source[], problems: string[] = []): Material {
  run.read = sources.flatMap(({ passages }) => passages.map(({ text }) => text));
  return { sources, problems };
}

/** « From: … » at the head of an attached message: whom a reply goes to. */
export function senderOf(run: Run, sources: Source[]): string | null {
  const mails = (run.input.attachments ?? []).filter((a) => a.kind === "connector" || a.name.toLowerCase().endsWith(".eml")).map((a) => a.name);
  for (const source of sources) {
    if (!mails.includes(source.name)) continue;
    const head = source.passages.slice(0, 2).map((p) => p.text).join("\n").slice(0, 1500);
    const line = head.split("\n").find((l) => /^(?:from|de|expediteur)\s*:/.test(fold(l)));
    const address = line && addressesIn(line)[0];
    if (address) return address;
  }
  return null;
}
