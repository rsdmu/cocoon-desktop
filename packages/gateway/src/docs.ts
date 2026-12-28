import { emptyContent } from "@cocoon/shared";
import { GatewayError, type Bus, type DocsPort, type FilesPort, type GrantsPort, type SessionsPort, type SettingsPort, type Vault } from "./ports.js";
import { adoptImages, imagesOf, originalOf, readAsset } from "./docs/assets.js";
import { createDecisions } from "./docs/decisions.js";
import { createEdits, DRAFT } from "./docs/edits.js";
import { createMaker } from "./docs/maker.js";
import { createOpening } from "./docs/opening.js";
import { toCanvas } from "./docs/record.js";
import { createRecords } from "./docs/records.js";
import { createSaving } from "./docs/saving.js";
import { createUploads } from "./docs/uploads.js";
import { checkContent, checkFormat, checkOps } from "./docs/validate.js";
import { applyOps, editKey, stamp } from "./docs/view.js";
import { createWordSync } from "./docs/word.js";
import { LABELS, labelOf, WORDS } from "./docs/words.js";

interface DocsDeps {
  vault: Vault;
  bus: Bus;
  files: FilesPort;
  grants: GrantsPort;
  sessions: SessionsPort;
  settings: SettingsPort;
  examplePath: (id: string) => string;
}

const bad = (): GatewayError => new GatewayError("bad_request", WORDS.badRequest);

export function createDocs({ vault, bus, files, grants, sessions, settings, examplePath }: DocsDeps): DocsPort {
  const records = createRecords({ vault, bus, sessions });
  const edits = createEdits(records);
  const make = createMaker({ vault, sessions, settings, records });
  const { find, store, purge } = records;
  const { commit, walk } = edits;
  const uploads = createUploads();
  const closing = new Set<string>();
  const uploadOf: DocsPort["getUpload"] = (id, sessionId) => (sessionId && !uploads.has(id) ? records.keptUpload(sessionId, id) : null) ?? uploads.get(id);

  const sessionExists = (id: string): boolean => {
    try {
      sessions.get(id);
      return true;
    } catch {
      return false;
    }
  };

  return {
    ...createOpening({ files, grants, sessions, examplePath, records, uploadOf, make }),
    ...createWordSync(records, edits, make),
    ...createDecisions(records, edits, settings),
    ...createSaving({ vault, files, grants, records, edits }),

    start(sessionId, { kind, title, content, author = "user", uploads: given = [] }) {
      const own = content ?? emptyContent(kind, settings.get().locale);
      checkContent(own);
      if (own.kind !== kind || kind === "source") throw bad();
      if (title !== undefined && typeof title !== "string") throw bad();
      const name = title?.replace(/\s+/g, " ").trim().slice(0, 300) || null;
      return make(sessionId, {
        content: own, title: name, origin: "draft", label: LABELS.started, by: { deviceId: "", author }, saved: false,
        uploads: given.map((id) => ({ id, ...uploadOf(id, sessionId) })),
      });
    },

    get: (id) => toCanvas(find(id)),

    close(id, sessionId) {
      // Detaching makes the sessions call back here for the same document.
      if (closing.has(id)) return;
      if (!sessionExists(sessionId)) {
        if (!sessions.sessionOfDoc(id)) purge(id);
        return;
      }
      const record = find(id);
      if (!sessions.get(sessionId).docs.some((d) => d.id === id)) throw new GatewayError("not_found", WORDS.docMissing);
      closing.add(id);
      try {
        sessions.detachDoc(sessionId, id);
        if (!sessions.sessionOfDoc(id)) {
          record.closed = true;
          store(record);
        }
      } finally {
        closing.delete(id);
      }
      bus.emit({ type: "doc_closed", sessionId, docId: id });
    },

    apply(id, baseRevision, ops, by, { step = false, join } = {}) {
      const record = find(id);
      if (baseRevision !== record.revision) throw new GatewayError("stale", WORDS.stale, toCanvas(record));
      checkOps(ops);
      if (ops.length === 0) return toCanvas(record);
      const stamped = ops.map((op) => stamp(op, by.author));
      const view = applyOps(record.present, stamped);
      adoptImages(vault, uploads, record, ops);
      if (ops.some((op) => op.op === "set_title")) record.autoTitle = false;
      const key = by.author === "cocoon" ? DRAFT : join ? `join:${join}` : editKey(ops);
      return commit(record, view, by, { label: labelOf(ops), key: step ? null : key, long: by.author === "cocoon" || Boolean(join) });
    },

    undo: (id, deviceId) => walk(id, deviceId, "undo"),
    redo: (id, deviceId) => walk(id, deviceId, "redo"),

    async download(id, format, marked) {
      checkFormat(format);
      const record = find(id);
      return files.render(toCanvas(record), format, { marked, locale: settings.get().locale, images: imagesOf(vault, record), original: () => originalOf(vault, record) });
    },

    source(id) {
      const record = find(id);
      const { content } = record.present;
      const bytes = originalOf(vault, record);
      if (!bytes || content.kind !== "source") throw new GatewayError("not_found", WORDS.notSource);
      return { bytes, mime: content.mime };
    },

    asset: (id, assetId) => readAsset(vault, uploads, find(id), assetId),

    putUpload: (name, bytes) => uploads.put(name, bytes),
    getUpload: uploadOf,
    halves: (id) => find(id).halves ?? {},
  };
}
