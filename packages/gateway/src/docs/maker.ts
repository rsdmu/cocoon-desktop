import { newId, type Bilingual, type CanvasDoc, type DocContent, type DocOrigin } from "@cocoon/shared";
import type { OpenedFile, SessionsPort, SettingsPort, Vault } from "../ports.js";
import { ownTitle } from "./content.js";
import type { DocRecord } from "./record.js";
import type { By, Records } from "./records.js";
import { untitled } from "./words.js";

interface NewDocument {
  content: DocContent;
  /** Null: the document names itself. */
  title: string | null;
  origin: DocOrigin;
  label: Bilingual;
  by: By;
  /** True when these words already stand in a file or in Word. */
  saved: boolean;
  file?: OpenedFile;
  /** The bytes of a PDF or an image, to show it as it is. */
  source?: Buffer;
  /** Files given in the window, kept with this work. */
  uploads?: Array<{ id: string; name: string; bytes: Buffer }>;
}

export type Make = (sessionId: string, input: NewDocument) => CanvasDoc;

export function createMaker(deps: { vault: Vault; sessions: SessionsPort; settings: SettingsPort; records: Records }): Make {
  const { vault, sessions, settings } = deps;
  const { find, store, adopt, purge, tell } = deps.records;

  return (sessionId, input) => {
    const id = newId("d");
    const written: string[] = [];
    const put = (name: string, bytes: Buffer): void => {
      vault.writeBytes(name, bytes);
      written.push(name);
    };
    try {
      const { content, file, source } = input;
      const at = new Date().toISOString();
      const assets: DocRecord["assets"] = {};
      for (const [index, asset] of (file?.assets ?? []).entries()) {
        const name = `docassets/${id}-${index}`;
        put(name, asset.bytes);
        assets[asset.id] = { name, mime: asset.mime };
      }
      const uploads: NonNullable<DocRecord["uploads"]> = {};
      for (const [index, upload] of (input.uploads ?? []).entries()) {
        const name = `docuploads/${id}-${index}`;
        put(name, upload.bytes);
        uploads[upload.id] = { name, file: upload.name };
      }
      if (source) put(`docsource/${id}`, source);
      const title = input.title || ownTitle(content) || untitled(content.kind, settings.get().locale);
      const sourcePath = file?.sourcePath ?? null;
      store({
        id,
        sessionId,
        origin: input.origin,
        sourcePath,
        savedPath: null,
        knownFiles: sourcePath && file?.sourceSha256 ? { [sourcePath]: file.sourceSha256 } : {},
        revision: 1,
        savedRevision: input.saved ? 1 : 0,
        warnings: file?.warnings ?? [],
        createdAt: at,
        updatedAt: at,
        autoTitle: !input.title,
        closed: false,
        present: { id: newId("rev"), at, label: input.label, title, content, layout: {} },
        undo: [],
        redo: [],
        proposals: [],
        assets,
        hasSource: source !== undefined,
        ...(input.uploads?.length ? { uploads } : {}),
        ...(file?.halves ? { halves: file.halves } : {}),
      });
      adopt(sessionId, id);
      sessions.attachDoc(sessionId, id);
      return tell(find(id), input.by);
    } catch (error) {
      // Half a document leaves nothing behind.
      purge(id);
      written.forEach(vault.remove);
      throw error;
    }
  };
}
