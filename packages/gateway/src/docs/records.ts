import type { CanvasDoc, ChangeSet } from "@cocoon/shared";
import { GatewayError, type Bus, type SessionsPort, type Vault } from "../ports.js";
import { readRecord, toCanvas, writeRecord, type DocRecord } from "./record.js";
import { WORDS } from "./words.js";

const ID = /^[a-z]+_[a-z0-9]+$/;

export type By = { deviceId: string; author: "user" | "cocoon" };
/** An act of the person that did not come with the name of a device. */
export const PERSON: By = { deviceId: "", author: "user" };

/** The documents at work: read once from the vault, written at each change, gone with their conversation. */
export function createRecords({ vault, bus, sessions }: { vault: Vault; bus: Bus; sessions: SessionsPort }) {
  const live = new Map<string, DocRecord>();

  const find = (id: string): DocRecord => {
    const known = live.get(id);
    if (known) return known;
    const stored = typeof id === "string" && ID.test(id) ? readRecord(vault, id) : null;
    if (!stored) throw new GatewayError("not_found", WORDS.docMissing);
    live.set(id, stored);
    return stored;
  };

  const store = (record: DocRecord): void => {
    live.set(record.id, record);
    writeRecord(vault, record);
  };

  const idsOf = (sessionId: string): string[] => vault.read<string[]>(`docsof/${sessionId}`) ?? [];

  const adopt = (sessionId: string, id: string): void => {
    const ids = idsOf(sessionId);
    if (!ids.includes(id)) vault.keep(`docsof/${sessionId}`, [...ids, id]);
  };

  const tell = (record: DocRecord, by: By): CanvasDoc => {
    const plain = toCanvas(record);
    const doc = vault.late(`docs/${record.id}`) ? { ...plain, warnings: [...plain.warnings, WORDS.notOnDisk] } : plain;
    bus.emit({ type: "doc", sessionId: record.sessionId, doc, by });
    return doc;
  };

  /** The sessions keep a copy of each set and send the `changes` event. */
  const tellSets = (sets: Iterable<ChangeSet>): void => {
    for (const set of sets) sessions.putChangeSet(set);
  };

  const purge = (id: string): void => {
    let record: DocRecord;
    try {
      record = find(id);
    } catch {
      return;
    }
    for (const asset of Object.values(record.assets)) vault.remove(asset.name);
    if (record.hasSource) vault.remove(`docsource/${id}`);
    vault.remove(`docs/${id}`);
    live.delete(id);
  };

  vault.whenKept((name) => {
    const record = name.startsWith("docs/") ? live.get(name.slice("docs/".length)) : undefined;
    if (record) tell(record, PERSON);
  });

  bus.on((event) => {
    if (event.type !== "session_deleted") return;
    for (const id of idsOf(event.sessionId)) {
      const holder = sessions.sessionOfDoc(id);
      if (!holder) {
        purge(id);
        continue;
      }
      // Another conversation still shows it.
      const record = find(id);
      record.sessionId = holder;
      store(record);
      adopt(holder, id);
    }
    vault.remove(`docsof/${event.sessionId}`);
  });

  return { find, store, adopt, tell, tellSets, purge };
}

export type Records = ReturnType<typeof createRecords>;
