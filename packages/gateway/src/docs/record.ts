import type { Bilingual, Block, CanvasDoc, ChangeSet, DocOrigin } from "@cocoon/shared";
import type { Vault } from "../ports.js";
import { createPacker, unpack, type Packed } from "./pack.js";
import type { View } from "./view.js";

export const UNDO_DEPTH = 100;
const UNDO_KEPT_ON_DISK = 20;

/** Suggestions that a later set said again, in its place. */
export interface Replaced {
  setId: string;
  changeIds: string[];
}

/** One state of the document. `label` says what made it. */
export interface Version extends View {
  id: string;
  at: string;
  label: Bilingual;
  /** The suggestions decided at this step, taken or refused: undoing it puts them back to wait. `back`: those that wait again since. */
  settled?: { setId: string; changeIds: string[]; refused?: string[]; back?: Replaced[] };
}

/** What a suggestion was made on, to know later whether it still fits. */
export interface Footing {
  /** The target in the document as it stood. */
  base: string | null;
  /** The target once the earlier suggestions of the set are applied. */
  working: string;
  /** The earlier suggestion without which this one means nothing. */
  needs?: string;
}

export interface Proposal {
  set: ChangeSet;
  footing: Record<string, Footing>;
  /** The tables its answers were made for, by block: an answer is taken only while its cell is still the same one. */
  tables?: Record<string, Block>;
  instead?: Replaced[];
}

export interface DocRecord {
  id: string;
  sessionId: string;
  origin: DocOrigin;
  sourcePath: string | null;
  savedPath: string | null;
  /** The print of each file as Cocoon last read or wrote it, by path. */
  knownFiles: Record<string, string>;
  revision: number;
  savedRevision: number;
  warnings: Bilingual[];
  createdAt: string;
  updatedAt: string;
  /** The title follows the first heading until the person writes one. */
  autoTitle: boolean;
  closed: boolean;
  present: Version;
  undo: Version[];
  redo: Version[];
  proposals: Proposal[];
  assets: Record<string, { name: string; mime: string }>;
  hasSource: boolean;
  /** The files given in the window that it was made from, by upload: `name` is their record, `file` what the person calls them. */
  uploads?: Record<string, { name: string; file: string }>;
  halves?: Record<string, string[]>;
  /** Only in memory: what was written says nothing of this. */
  unwritten?: boolean;
}

type PackedVersion = Omit<Version, "content"> & { content: Packed };
type StoredRecord = Omit<DocRecord, "present" | "undo" | "redo" | "unwritten"> & {
  pool: unknown[];
  present: PackedVersion;
  undo: PackedVersion[];
  redo: PackedVersion[];
};

export function writeRecord(vault: Vault, record: DocRecord): void {
  const { pool, pack } = createPacker();
  const packed = (v: Version): PackedVersion => ({ ...v, content: pack(v.content) });
  const { unwritten: _unwritten, ...rest } = record;
  const stored: StoredRecord = {
    ...rest,
    present: packed(record.present),
    undo: record.undo.slice(-UNDO_KEPT_ON_DISK).map(packed),
    redo: record.redo.slice(-UNDO_KEPT_ON_DISK).map(packed),
    pool,
  };
  vault.keep(`docs/${record.id}`, stored);
  record.unwritten = vault.late(`docs/${record.id}`);
}

export function readRecord(vault: Vault, id: string): DocRecord | null {
  const stored = vault.read<StoredRecord>(`docs/${id}`);
  if (!stored) return null;
  const { pool, ...rest } = stored;
  const whole = (v: PackedVersion): Version => ({ ...v, content: unpack(v.content, pool) });
  return { ...rest, present: whole(stored.present), undo: stored.undo.map(whole), redo: stored.redo.map(whole) };
}

export function toCanvas(r: DocRecord): CanvasDoc {
  return {
    id: r.id,
    title: r.present.title,
    origin: r.origin,
    sourcePath: r.sourcePath,
    savedPath: r.savedPath,
    revision: r.revision,
    savedRevision: r.savedRevision,
    content: r.present.content,
    warnings: r.warnings,
    ...(r.unwritten ? { unwritten: true as const } : {}),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    canUndo: r.undo.length > 0,
    canRedo: r.redo.length > 0,
  };
}
