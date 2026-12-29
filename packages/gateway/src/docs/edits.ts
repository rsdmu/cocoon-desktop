import { newId, type Bilingual, type CanvasDoc, type ChangeSet } from "@cocoon/shared";
import { ownTitle } from "./content.js";
import { mark, refresh } from "./proposals.js";
import { toCanvas, UNDO_DEPTH, type DocRecord, type Version } from "./record.js";
import type { By, Records } from "./records.js";
import type { View } from "./view.js";

/** Edits closer than this, by the same hand on the same thing, are undone together. */
const ONE_STEP_MS = 1500;
/** The key of what Cocoon writes while it makes a document: all of it is one step, however long it takes. */
export const DRAFT = "draft";

/** The only way a live document changes: a new state, or a walk among the earlier ones. */
export function createEdits({ find, store, tell, tellSets }: Records) {
  /** The last edit of each document, to join the next one to it. */
  const lastEdit = new WeakMap<DocRecord, { key: string; at: number }>();

  /** What every change does at the end: numbers, suggestions, disk, then events. */
  const finish = (record: DocRecord, by: By, touched: string[] = [], settled?: Version["settled"]): CanvasDoc => {
    // A refusal alone changes no word: what was saved still is.
    if (settled && !settled.changeIds.length && record.savedRevision === record.revision) record.savedRevision += 1;
    record.revision += 1;
    record.updatedAt = new Date().toISOString();
    if (record.autoTitle) {
      const title = ownTitle(record.present.content);
      if (title) record.present = { ...record.present, title };
    }
    const sets = new Set(refresh(record.proposals, record.present).map((s) => s.id));
    for (const id of touched) sets.add(id);
    store(record);
    const doc = tell(record, by);
    // Those that wait first: there is always something to accept on the screen.
    const waits = (set: ChangeSet): number => Number(set.changes.some((change) => change.status === "pending"));
    tellSets(record.proposals.filter((p) => sets.has(p.set.id)).map((p) => p.set).sort((a, b) => waits(b) - waits(a)));
    return doc;
  };

  const commit = (
    record: DocRecord,
    view: View,
    by: By,
    /** `long`: one step with the edit before it of the same key, however long ago. */
    step: { label: Bilingual; key?: string | null; long?: boolean; settled?: Version["settled"]; touched?: string[] },
  ): CanvasDoc => {
    const now = Date.now();
    const key = step.key ? `${by.author}:${by.deviceId}:${step.key}` : null;
    const last = lastEdit.get(record);
    // Nobody touched it since it was made: a letter does not lose its last line by « undo that ».
    const untouched = step.key === DRAFT && !record.undo.length;
    const joins = untouched || (key !== null && last?.key === key && (step.long || now - last.at < ONE_STEP_MS));
    if (joins) {
      record.present = { ...record.present, ...view, at: new Date(now).toISOString() };
    } else {
      record.undo = [...record.undo, record.present].slice(-UNDO_DEPTH);
      record.present = {
        ...view,
        id: newId("rev"),
        at: new Date(now).toISOString(),
        label: step.label,
        ...(step.settled ? { settled: step.settled } : {}),
      };
    }
    record.redo = [];
    if (key) lastEdit.set(record, { key, at: now });
    else lastEdit.delete(record);
    return finish(record, by, step.touched, step.settled);
  };

  /** Undo and redo: the same walk, each its way. A suggestion follows the state it made. */
  const walk = (id: string, deviceId: string, way: "undo" | "redo"): CanvasDoc => {
    const record = find(id);
    const target = record[way].at(-1);
    if (!target) return toCanvas(record);
    const from = record.present;
    const other = way === "undo" ? "redo" : "undo";
    record[way] = record[way].slice(0, -1);
    record[other] = [...record[other], from].slice(-UNDO_DEPTH);
    record.present = target;
    lastEdit.delete(record);
    const settled = way === "undo" ? from.settled : target.settled;
    if (settled) {
      mark(record.proposals, settled.setId, settled.changeIds, way === "undo" ? "pending" : "accepted");
      mark(record.proposals, settled.setId, settled.refused ?? [], way === "undo" ? "pending" : "rejected");
      for (const { setId, changeIds } of settled.back ?? []) mark(record.proposals, setId, changeIds, way === "undo" ? "replaced" : "pending");
    }
    return finish(record, { deviceId, author: "user" }, settled ? [settled.setId, ...(settled.back ?? []).map((one) => one.setId)] : [], settled);
  };

  return { commit, walk };
}

export type Edits = ReturnType<typeof createEdits>;
