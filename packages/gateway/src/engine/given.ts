import type { Attachment, Bilingual, CanvasDoc, ChatMessage, DocContent } from "@cocoon/shared";
import type { Run } from "./run.js";

/** A file of a request, or the open document, not read yet. */
export interface Given {
  name: string;
  /** It is the document on the left. */
  open: boolean;
  sourcePath: string;
  load(): Promise<{ content: DocContent; warnings: Bilingual[] }>;
  /** Of a PDF: where its bytes are, to look for the lines printed on it. */
  blanksFrom?: () => string | Buffer;
}

const isUnchanged = (doc: CanvasDoc): boolean => doc.origin === "file" && doc.revision === doc.savedRevision;

const isPdf = (name: string): boolean => /\.pdf$/i.test(name);

export const ofDoc = (doc: CanvasDoc, open: boolean, docs?: Run["deps"]["docs"]): Given => ({
  name: doc.title,
  open,
  sourcePath: doc.sourcePath && isUnchanged(doc) ? doc.sourcePath : `doc:${doc.id}`,
  load: async () => ({ content: doc.content, warnings: doc.warnings }),
  ...(docs && doc.content.kind === "source" && doc.content.mime === "application/pdf" ? { blanksFrom: () => docs.source(doc.id).bytes } : {}),
});

export function ofFile(run: Run, file: Attachment): Given | null {
  const { files, grants, docs, connectors } = run.deps;
  const named = { name: file.name, open: false };
  switch (file.kind) {
    case "file": {
      const load = async () => files.open(grants.assert(file.path, "read"));
      try {
        return { ...named, sourcePath: grants.assert(file.path, "read"), load, ...(isPdf(file.path) ? { blanksFrom: () => grants.assert(file.path, "read") } : {}) };
      } catch {
        return { ...named, sourcePath: file.path, load };
      }
    }
    case "upload":
      return { ...named, sourcePath: `upload:${file.uploadId}`, load: async () => { const { name, bytes } = docs.getUpload(file.uploadId, run.session.id); return files.openUpload(name, bytes); }, ...(isPdf(file.name) ? { blanksFrom: () => docs.getUpload(file.uploadId, run.session.id).bytes } : {}) };
    case "doc":
      return ofDoc(docs.get(file.docId), false);
    case "connector":
      return file.itemId ? {
        ...named,
        sourcePath: `${file.connectorId}:${file.itemId}`,
        load: async () => {
          const { text } = await connectors.read(file, run.signal);
          return { content: { kind: "text", blocks: text.split("\n").filter((line) => line.trim()).map((line, i) => ({ id: `b${i}`, type: "paragraph", runs: [{ text: line }], author: "source" })) }, warnings: [] };
        },
      } : null;
    default:
      return null;
  }
}

/** The messages before the answer being written. */
export const before = (run: Run): ChatMessage[] => run.session.messages.slice(0, run.session.messages.findIndex((m) => m.id === run.live.message.id));

/** What is attached to this request, else to the last one that had something. `hidden`: files of the computer that a phone may not read again. */
export function attached(run: Run): { files: Attachment[]; hidden: boolean } {
  const now = run.input.attachments ?? [];
  const given = now.length ? now : (before(run).slice(0, -1).findLast((m) => m.role === "user" && m.attachments.length)?.attachments ?? []);
  // A phone reads what was sent to the conversation, never a path of the computer.
  const files = given.filter((file) => run.device.kind !== "phone" || file.kind === "upload" || now.length > 0);
  return { files, hidden: files.length < given.length };
}
