import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { CanvasDoc } from "@cocoon/shared";
import { GatewayError, type DocsPort, type FilesPort, type GrantsPort, type OpenedFile, type SessionsPort } from "../ports.js";
import { fileTitle } from "./content.js";
import type { Make } from "./maker.js";
import { toCanvas, type DocRecord } from "./record.js";
import { PERSON, type Records } from "./records.js";
import { LABELS, WORDS } from "./words.js";

interface OpeningDeps {
  files: FilesPort;
  grants: GrantsPort;
  sessions: SessionsPort;
  examplePath: (id: string) => string;
  records: Records;
  uploadOf: DocsPort["getUpload"];
  make: Make;
}

/** From a file of the computer, an upload or an example to a document on the left. */
export function createOpening({ files, grants, sessions, examplePath, records, uploadOf, make }: OpeningDeps): Pick<DocsPort, "open"> {
  const { find } = records;
  const opening = new Map<string, Promise<CanvasDoc>>();

  const fromFile = (sessionId: string, file: OpenedFile, name: string, bytes: () => Buffer): CanvasDoc =>
    make(sessionId, {
      content: file.content,
      title: fileTitle(name) || file.title,
      origin: "file",
      label: LABELS.opened,
      by: PERSON,
      saved: true,
      file,
      ...(file.content.kind === "source" ? { source: bytes() } : {}),
    });

  /** Another program wrote in the file since: the person who opens it wants what it holds now. The document of before stays open, with what they wrote in it. */
  const isOlder = ({ knownFiles }: DocRecord, target: string): boolean => {
    const known = knownFiles[target];
    try {
      return known !== undefined && createHash("sha256").update(readFileSync(target)).digest("hex") !== known;
    } catch {
      return false;
    }
  };

  /** The open document of this conversation that came from this file. */
  const alreadyOpen = (sessionId: string, target: string): DocRecord | null => {
    for (const { id, sourcePath } of sessions.get(sessionId).docs) {
      if (sourcePath === target && !find(id).closed && !isOlder(find(id), target)) return find(id);
    }
    return null;
  };

  const openPath = async (sessionId: string, given: string): Promise<CanvasDoc> => {
    const target = grants.assert(given, "read");
    const reuse = (known: string): CanvasDoc | null => {
      const record = alreadyOpen(sessionId, known);
      if (!record) return null;
      sessions.attachDoc(sessionId, record.id);
      return toCanvas(record);
    };
    const open = reuse(target);
    if (open) return open;
    const key = `${sessionId}\n${target}`;
    const pending = opening.get(key);
    if (pending) return pending;
    const work = files
      .open(target)
      .then((file) => (file.sourcePath && reuse(file.sourcePath)) || fromFile(sessionId, file, target, () => readFileSync(target)))
      .finally(() => opening.delete(key));
    opening.set(key, work);
    return work;
  };

  return {
    async open(sessionId, input) {
      sessions.get(sessionId); // Refuses an unknown conversation before anything is read.
      if ("path" in input && typeof input.path === "string") return openPath(sessionId, input.path);
      let name: string;
      let bytes: Buffer;
      if ("uploadId" in input && typeof input.uploadId === "string") {
        ({ name, bytes } = uploadOf(input.uploadId, input.kept === false ? undefined : sessionId));
      } else if ("exampleId" in input && typeof input.exampleId === "string") {
        const target = examplePath(input.exampleId);
        name = path.basename(target);
        bytes = readFileSync(target);
      } else throw new GatewayError("bad_request", WORDS.badRequest);
      const file = await files.openUpload(name, bytes);
      return fromFile(sessionId, { ...file, sourcePath: null, sourceSha256: null }, name, () => bytes);
    },
  };
}
