import {
  emptyContent, newId, opsConflict,
  type Block, type CanvasDoc, type ChangeSet, type DocContent, type DocKind, type DocOp, type ExportFormat, type HistoryEntry,
  type SaveInput, type SaveResult, type SessionDetail, type SessionSummary,
} from "@cocoon/shared";
import { applyToDoc } from "../edits/ops.js";
import { clientWords } from "../say.js";
import { ClientError, type Step } from "../types.js";
import { reportPages, scanText } from "./fixtures/docs.js";
import { both, summaryOf } from "./fixtures/make.js";
import * as places from "./fixtures/places.js";
import { summaryOfSession } from "./fixtures/talk.js";
import { giveFile, pdfUrl, scanUrl } from "./media.js";
import { Office, refuse } from "./office.js";
import { fixtures } from "./state.js";

type Version = Pick<CanvasDoc, "title" | "content">;

const EXAMPLES: Record<string, string> = { ex_letter: "d_letter", ex_budget: "d_budget", ex_slides: "d_briefing", ex_email: "d_reply", ex_find: "d_report" };

/** A file with this name opens as the invented document of the same kind. */
function modelFor(name: string): string {
  if (/\.(xlsx|csv)$/i.test(name)) return "d_budget";
  if (/\.pptx$/i.test(name)) return "d_briefing";
  if (/\.eml$/i.test(name)) return "d_reply";
  if (/\.pdf$/i.test(name)) return "d_report";
  return /\.(png|jpe?g|tiff?)$/i.test(name) ? "d_scan" : "d_letter";
}

/** The left side of the mock: documents, proposals, saving. */
export class OfficeWork extends Office {
  private readonly past = new Map<string, Version[]>();
  private readonly future = new Map<string, Version[]>();
  private readonly uploads = new Map<string, string>();

  protected detail(id: string): SessionDetail {
    return this.held.details.find((one) => one.id === id)
      ?? refuse("not_found", both("This conversation is not here any more.", "Cette conversation n’est plus ici."));
  }
  protected touch(detail: SessionDetail, values: Partial<SessionDetail> = {}): SessionSummary {
    Object.assign(detail, values, { updatedAt: new Date().toISOString() });
    return this.tellSession(detail);
  }
  protected tellSession(detail: SessionDetail): SessionSummary {
    detail.docs = detail.docs.map((one) => summaryOf(this.found(one.id)));
    const session = summaryOfSession(detail);
    this.held.app.sessions = this.held.details.map(summaryOfSession);
    this.emit({ type: "session", session });
    return session;
  }

  private found(id: string): CanvasDoc {
    return this.held.docs.find((one) => one.id === id)
      ?? refuse("not_found", both("This work is not open any more.", "Ce travail n’est plus ouvert."));
  }
  protected newDoc(detail: SessionDetail, title: string, content: DocContent, more: Partial<CanvasDoc> = {}): CanvasDoc {
    const at = new Date().toISOString();
    const doc: CanvasDoc = {
      id: newId("d"), title, origin: "draft", sourcePath: null, savedPath: null, revision: 1, savedRevision: 0, content, warnings: [],
      createdAt: at, updatedAt: at, canUndo: false, canRedo: false, ...more,
    };
    this.held.docs.push(doc);
    detail.docs.push(summaryOf(doc));
    this.tellDoc(doc, "cocoon");
    this.touch(detail, { activeDocId: doc.id });
    return doc;
  }
  private tellDoc(doc: CanvasDoc, author: "user" | "cocoon" = "user"): void {
    const owners = this.held.details.filter((one) => one.docs.some((d) => d.id === doc.id));
    this.emit({ type: "doc", sessionId: owners[0]?.id ?? "", doc, by: { deviceId: this.held.app.me.deviceId, author } });
    for (const detail of owners) this.tellSession(detail);
  }
  /** One revision more, with the former one kept for « undo ». */
  private write(doc: CanvasDoc, next: Version, from: "edit" | "undo" | "redo" = "edit"): CanvasDoc {
    const past = this.past.get(doc.id) ?? [];
    const future = this.future.get(doc.id) ?? [];
    (from === "undo" ? future : past).push({ title: doc.title, content: doc.content });
    if (from === "edit") future.length = 0;
    this.past.set(doc.id, past);
    this.future.set(doc.id, future);
    Object.assign(doc, {
      title: next.title, content: next.content, revision: doc.revision + 1, updatedAt: new Date().toISOString(),
      canUndo: past.length > 0, canRedo: future.length > 0,
    });
    this.tellDoc(doc);
    return doc;
  }

  openDoc(
    sessionId: string, input: { path: string } | { uploadId: string } | { exampleId: string } | { kind: DocKind; title?: string },
  ): Promise<CanvasDoc> {
    return this.reply(() => {
      const detail = this.detail(sessionId);
      if ("kind" in input) return this.newDoc(detail, input.title ?? this.held.ctx.t("Untitled", "Sans titre"), emptyContent(input.kind, this.locale));
      const name = "path" in input ? input.path.split("/").pop()! : "uploadId" in input ? (this.uploads.get(input.uploadId) ?? "") : "";
      const model = "exampleId" in input ? EXAMPLES[input.exampleId] : modelFor(name);
      const from = fixtures(this.locale).docs.find((one) => one.id === model)
        ?? refuse("not_found", both("This example does not exist.", "Cet exemple n’existe pas."));
      const sourcePath = "path" in input ? input.path : from.sourcePath;
      return this.newDoc(detail, name.replace(/\.\w+$/, "") || from.title, from.content, { origin: "file", sourcePath, savedRevision: 1 });
    }, 400);
  }
  doc(id: string): Promise<CanvasDoc> {
    return this.reply(() => this.found(id));
  }
  closeDoc(id: string, sessionId: string): Promise<void> {
    return this.reply(() => {
      const detail = this.detail(sessionId);
      detail.docs = detail.docs.filter((one) => one.id !== id);
      this.emit({ type: "doc_closed", sessionId, docId: id });
      this.touch(detail, { activeDocId: detail.activeDocId === id ? (detail.docs.at(-1)?.id ?? null) : detail.activeDocId });
    });
  }
  applyOps(id: string, baseRevision: number, ops: DocOp[], _step?: Step): Promise<CanvasDoc> {
    return this.reply(() => {
      const doc = this.found(id);
      if (doc.revision !== baseRevision) throw new ClientError("stale", clientWords.conflict, structuredClone(doc));
      const next = applyToDoc(doc, ops);
      for (const changeSet of this.held.changeSets.filter((one) => one.docId === id)) {
        const touched = changeSet.changes.filter((c) => c.status === "pending" && ops.some((op) => opsConflict(op, c.op)));
        for (const change of touched) change.status = "stale";
        if (touched.length) this.emit({ type: "changes", sessionId: changeSet.sessionId, changeSet });
      }
      return this.write(doc, next);
    });
  }
  undo(id: string): Promise<CanvasDoc> {
    return this.reply(() => this.step(id, this.past, "undo"));
  }
  redo(id: string): Promise<CanvasDoc> {
    return this.reply(() => this.step(id, this.future, "redo"));
  }
  private step(id: string, from: Map<string, Version[]>, way: "undo" | "redo"): CanvasDoc {
    const version = from.get(id)?.pop();
    return version ? this.write(this.found(id), version, way) : this.found(id);
  }

  settle(
    docId: string, setId: string, choice: { accept?: string[] | "all"; reject?: string[] | "all" },
  ): Promise<{ doc: CanvasDoc; changeSet: ChangeSet }> {
    return this.reply(() => {
      const doc = this.found(docId);
      const changeSet = this.held.changeSets.find((one) => one.id === setId)
        ?? refuse("not_found", both("These proposals are gone.", "Ces propositions n’existent plus."));
      const chosen = (list: string[] | "all" | undefined, id: string) => list === "all" || !!list?.includes(id);
      let next = doc;
      for (const change of changeSet.changes.filter((one) => one.status === "pending")) {
        if (chosen(choice.accept, change.id)) {
          try {
            next = applyToDoc(next, [change.op]);
            change.status = "accepted";
          } catch {
            change.status = "stale";
          }
        } else if (chosen(choice.reject, change.id)) change.status = "rejected";
      }
      if (next !== doc) this.write(doc, next);
      this.emit({ type: "changes", sessionId: changeSet.sessionId, changeSet });
      return { doc, changeSet };
    });
  }

  save(docId: string, input: SaveInput): Promise<SaveResult> {
    return this.reply(() => {
      const doc = this.found(docId);
      const over = input.mode === "overwrite" ? doc.sourcePath : null;
      const targetPath = over ?? `${input.path ?? this.held.app.settings.saveFolder}/${doc.title}.${input.format}`;
      Object.assign(doc, { savedRevision: doc.revision, savedPath: targetPath });
      this.tellDoc(doc);
      const receipt = { ...places.receipt(this.held.ctx, 0), targetPath, summary: doc.title, ...(over ? {} : { backupPath: null, previousSha256: null }) };
      return { receipt, fileName: targetPath.split("/").pop()!, doc };
    }, 600);
  }
  download(docId: string, format: ExportFormat): Promise<string[]> {
    return this.reply(() => {
      giveFile(`${this.found(docId).title}.${format}`, this.found(docId).title);
      return [];
    }, 300);
  }
  history(_docId: string): Promise<HistoryEntry[]> {
    return this.reply(() => places.history(this.held.ctx));
  }
  restore(docId: string, _entryId: string): Promise<CanvasDoc> {
    return this.reply(() => this.write(this.found(docId), this.past.get(docId)?.[0] ?? this.found(docId)));
  }
  sourceUrl(docId: string): Promise<string> {
    return this.reply(() => {
      const { content } = this.found(docId);
      const image = content.kind === "source" && content.mime.startsWith("image/");
      return image ? scanUrl(scanText(this.held.ctx)) : pdfUrl(reportPages(this.held.ctx));
    });
  }
  assetUrl(_docId: string, _assetId: string): Promise<string> {
    return this.reply(() => scanUrl(scanText(this.held.ctx)));
  }
  sendWordDoc(input: { sessionId: string; title: string; blocks: Block[]; docId?: string }): Promise<CanvasDoc> {
    return this.reply(() => {
      const content: DocContent = { kind: "text", blocks: input.blocks };
      if (input.docId) return this.write(this.found(input.docId), { title: input.title, content });
      return this.newDoc(this.detail(input.sessionId), input.title, content, { origin: "word" });
    });
  }
  async upload(file: File, onProgress?: (part: number) => void): Promise<{ uploadId: string; name: string; size: number }> {
    for (const part of [0.2, 0.5, 0.8, 1]) {
      await this.wait(120);
      onProgress?.(part);
    }
    return this.reply(() => {
      const uploadId = newId("up");
      this.uploads.set(uploadId, file.name);
      return { uploadId, name: file.name, size: file.size };
    }, 0);
  }
}
