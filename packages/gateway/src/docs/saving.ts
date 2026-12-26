import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { putBack, type CanvasDoc, type EditReceipt, type HistoryEntry, type SaveInput } from "@cocoon/shared";
import { GatewayError, type DocsPort, type FilesPort, type GrantsPort, type Vault } from "../ports.js";
import { imagesOf, keepAsset, originalOf } from "./assets.js";
import type { Edits } from "./edits.js";
import { toCanvas, type DocRecord } from "./record.js";
import { PERSON, type Records } from "./records.js";
import { checkSave } from "./validate.js";
import { fileLabel, LABELS, WORDS } from "./words.js";

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

interface SavingDeps {
  vault: Vault;
  files: FilesPort;
  grants: GrantsPort;
  records: Records;
  edits: Edits;
}

/** From a document to the files of the computer, and back to an earlier version of either. */
export function createSaving({ vault, files, grants, records, edits }: SavingDeps): Pick<DocsPort, "save" | "history" | "restore"> {
  const { find, store, tell } = records;
  const { commit } = edits;
  const queues = new Map<string, Promise<unknown>>();

  /** Files are slow: two saves of one document wait for each other. */
  const inTurn = <T>(id: string, work: () => Promise<T>): Promise<T> => {
    const mine = (queues.get(id) ?? Promise.resolve()).then(work, work);
    const settled = mine.catch(() => undefined).then(() => {
      if (queues.get(id) === settled) queues.delete(id);
    });
    queues.set(id, settled);
    return mine;
  };

  const save = async (id: string, input: SaveInput) => {
    checkSave(input);
    const record = find(id);
    const doc = toCanvas(record);
    let wanted = input;
    let expected: string | null = null;
    if (input.mode === "overwrite") {
      const own = [record.savedPath, record.sourcePath].find((p) => p && path.extname(p).toLowerCase() === `.${input.format}`);
      const target = input.path ?? own;
      if (target) {
        wanted = { ...input, path: target };
        const real = grants.assert(target, "write");
        expected = record.knownFiles[target] ?? record.knownFiles[real] ?? null;
        if (expected && existsSync(real) && sha256(readFileSync(real)) !== expected) {
          throw new GatewayError("stale", WORDS.fileChanged, doc);
        }
      } else {
        wanted = { ...input, mode: "copy" }; // Nothing of this format to write over yet.
      }
    }
    const receipt = await files.save(doc, wanted, expected, imagesOf(vault, record), () => originalOf(vault, record));
    find(id); // Refuses a document deleted while the file was being written.
    // The person may have gone on writing: only what was given to the file is saved.
    record.savedPath = receipt.targetPath;
    record.savedRevision = Math.max(record.savedRevision, doc.revision);
    record.knownFiles[receipt.targetPath] = receipt.newSha256;
    store(record);
    return { receipt, fileName: path.basename(receipt.targetPath), doc: tell(record, PERSON) };
  };

  const receiptsOf = (record: DocRecord): EditReceipt[] => {
    const paths = new Set([record.sourcePath, record.savedPath].filter((p): p is string => p !== null));
    const found = new Map<string, EditReceipt>();
    for (const target of paths) for (const receipt of files.receipts(target)) found.set(receipt.revisionId, receipt);
    return [...found.values()].filter((r) => r.backupPath !== null);
  };

  const restoreFile = async (record: DocRecord, revisionId: string): Promise<CanvasDoc> => {
    const receipt = receiptsOf(record).find((r) => r.revisionId === revisionId);
    if (!receipt) throw new GatewayError("not_found", WORDS.versionMissing);
    const done = await files.restore(receipt);
    record.knownFiles[done.targetPath] = done.newSha256;
    const file = await files.open(done.targetPath);
    // A PDF made from a text is read as pages: the file is back, the text on the left stays.
    if (file.content.kind !== record.present.content.kind) {
      store(record);
      return tell(record, PERSON);
    }
    for (const asset of file.assets ?? []) keepAsset(vault, record, asset);
    // The commit adds one to the revision: that one is what stands in the file.
    record.savedRevision = record.revision + 1;
    const { content } = record.present;
    const read = content.kind === "source" && file.content.kind === "source" && content.fields ? putBack(content, file.content) : file.content;
    return commit(record, { title: record.present.title, content: read, layout: {} }, PERSON, { label: LABELS.restored });
  };

  return {
    save: (id, input) => inTurn(id, () => save(id, input)),

    history(id) {
      const record = find(id);
      const entries: HistoryEntry[] = [
        ...record.undo.map((v) => ({ id: `rev:${v.id}`, at: v.at, label: v.label, kind: "revision" as const })),
        ...receiptsOf(record).map((receipt) => ({
          id: `file:${receipt.revisionId}`,
          at: receipt.createdAt,
          label: fileLabel(path.basename(receipt.targetPath)),
          kind: "file" as const,
          receipt,
        })),
      ];
      return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    },

    async restore(id, entryId) {
      const record = find(id);
      if (typeof entryId !== "string") throw new GatewayError("bad_request", WORDS.badRequest);
      if (entryId.startsWith("file:")) return inTurn(id, () => restoreFile(record, entryId.slice(5)));
      const version = record.undo.find((v) => `rev:${v.id}` === entryId);
      if (!version) throw new GatewayError("not_found", WORDS.versionMissing);
      const { title, content, layout } = version;
      return commit(record, { title, content, layout }, PERSON, { label: LABELS.restored });
    },
  };
}
