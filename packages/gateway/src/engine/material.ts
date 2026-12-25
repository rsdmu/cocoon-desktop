import {
  blockText,
  type Attachment,
  type CanvasDoc,
  type Citation,
  type DocContent,
  type LocaleCode,
} from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { passagesOf, type Passage, type Source } from "./context.js";
import { fold, keywords } from "./language.js";
import { Aborted, check, orStop, type Run } from "./run.js";
import { sheetPassages } from "./sheets.js";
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

function passagesOfContent(content: DocContent, base: { sourcePath: string; fileName: string }, locale: LocaleCode): Passage[] {
  const at = place(locale);
  switch (content.kind) {
    case "sheet":
      return sheetPassages(content.sheets, base);
    case "source":
      return content.pages.flatMap((page) => passagesOf(page.text, base, () => at.page(page.number)));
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

export function docSource(doc: CanvasDoc, locale: LocaleCode): Source {
  return { name: doc.title, passages: passagesOfContent(doc.content, { sourcePath: doc.sourcePath ?? `doc:${doc.id}`, fileName: doc.title }, locale) };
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

async function read(run: Run, attachment: Attachment): Promise<Source[]> {
  const { files, grants, docs, connectors } = run.deps;
  switch (attachment.kind) {
    case "file": {
      const real = grants.assert(attachment.path, "read");
      const found = await files.extract(real);
      return [{ name: attachment.name, passages: fromExtract(found, { sourcePath: real, fileName: attachment.name }, run.locale) }];
    }
    case "upload": {
      const { name, bytes } = docs.getUpload(attachment.uploadId);
      const opened = await files.openUpload(name, bytes);
      return [{ name, passages: passagesOfContent(opened.content, { sourcePath: `upload:${attachment.uploadId}`, fileName: name }, run.locale) }];
    }
    case "doc":
      return [docSource(docs.get(attachment.docId), run.locale)];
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

async function search(run: Run, folders: string[]): Promise<Source[]> {
  const found = await run.deps.files.searchFolders(keywords(run.request).join(" ") || run.request, folders);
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

/**
 * What the person attached before in this conversation, the last first: « and in December? » asks
 * about the same file. Not when a file is open on the left: that one is what is spoken of.
 */
function attachedBefore(run: Run): Attachment[] {
  if (run.doc && run.doc.origin !== "draft") return [];
  const at = run.session.messages.findIndex((m) => m.id === run.live.message.id);
  const before = run.session.messages.slice(0, at < 0 ? undefined : Math.max(0, at - 1));
  const seen = new Set<string>();
  return before.toReversed().flatMap((m) => (m.role === "user" ? m.attachments : [])).filter((a) => {
    // A phone reads what was sent to the conversation, never a path of the computer.
    if (run.device.kind === "phone" && a.kind !== "upload") return false;
    const key = JSON.stringify(a);
    return !seen.has(key) && Boolean(seen.add(key));
  }).slice(0, KEPT_FILES);
}

/** Each thing read is a step the person sees; a refusal is a failed step and a plain sentence. */
export async function gather(run: Run, options: { doc?: boolean; folders?: boolean } = {}): Promise<Material> {
  const out: Material = { sources: [], problems: [] };
  const tasks: Array<{ name: string; kind: "read" | "search" | "connector"; label: ReturnType<typeof STEP.reading>; work: () => Promise<Source[]> }> = [];
  const own = run.input.attachments ?? [];
  const attachments = own.length || options.folders ? own : attachedBefore(run);
  // A file of before that is gone shows as a failed step: it does not stop a request that may not need it.
  const tell = (sentence: string) => void (attachments === own && out.problems.push(sentence));
  if (options.doc && run.doc && !attachments.some((a) => a.kind === "doc" && a.docId === run.doc!.id)) {
    const doc = run.doc;
    tasks.push({ name: doc.title, kind: "read", label: STEP.reading(doc.title), work: async () => [docSource(doc, run.locale)] });
  }
  for (const a of attachments) {
    const kind = a.kind === "folder" ? "search" : a.kind === "connector" ? "connector" : "read";
    const label = kind === "search" ? STEP.searching(a.name) : kind === "connector" ? STEP.connector(a.name) : STEP.reading(a.name);
    tasks.push({ name: a.name, kind, label, work: () => read(run, a) });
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
      if (!found.length) tell(task.kind === "search" ? SAY.nothingFound(run.locale) : SAY.unread(run.locale, task.name));
      out.sources.push(...found);
      run.live.mark(step, found.length || task.kind === "search" ? "done" : "failed");
    } catch (error) {
      if (error instanceof Aborted) throw error;
      const sentence = problem(run, task.name, error, task.kind === "search");
      tell(sentence);
      run.live.mark(step, "failed", sentence);
    }
  }
  return out;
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

export const ADDRESSES = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
export const addressesIn = (text: string): string[] => [...new Set(text.match(ADDRESSES) ?? [])];
