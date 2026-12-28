import type { Vault } from "../ports.js";
import { FOLDER, isStored, missing, settle, type Stored } from "./record.js";

const WRITE_EVERY = 500;

export interface Entry {
  data: Stored;
  timer: NodeJS.Timeout | null;
  /** Used since this start: with « keep nothing », only those of an earlier start are removed. */
  live: boolean;
}

/** Every conversation in memory, and its record in the vault. Writes are grouped while words stream. */
export interface SessionStore {
  all(): Entry[];
  add(data: Stored): Entry;
  find(id: string): Entry;
  /** Null when the conversation was just deleted: the late words of an answer go nowhere. */
  findLate(id: string): Entry | null;
  /** Forgets the conversation, in memory and on disk. */
  drop(id: string): Entry;
  write(entry: Entry): void;
  writeSoon(entry: Entry): void;
  touch(entry: Entry): void;
  flush(): void;
}

export function createStore(vault: Vault): SessionStore {
  const entries = new Map<string, Entry>();
  /** Deleted while an answer was still being written: its last words are ignored, not an error. */
  const removed = new Set<string>();

  const cancel = (entry: Entry): void => {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
  };

  const write = (entry: Entry): void => {
    cancel(entry);
    vault.keep(`${FOLDER}/${entry.data.id}`, entry.data);
  };

  const load = (name: string): void => {
    let data: unknown = null;
    try {
      data = vault.read<unknown>(name);
    } catch (error) {
      console.error("[sessions] a conversation could not be read", error);
    }
    if (!isStored(data, name)) return;
    const entry: Entry = { data, timer: null, live: false };
    entries.set(data.id, entry);
    if (settle(data)) write(entry);
  };
  vault.list(FOLDER).forEach(load);

  const find = (id: string): Entry => {
    const entry = entries.get(id);
    if (!entry) throw missing("session");
    return entry;
  };

  return {
    all: () => [...entries.values()],
    find,
    findLate: (id) => (removed.has(id) ? null : find(id)),
    write,
    writeSoon(entry) {
      entry.timer ??= setTimeout(() => write(entry), WRITE_EVERY);
      entry.timer.unref?.();
    },
    add(data) {
      const entry: Entry = { data, timer: null, live: true };
      entries.set(data.id, entry);
      write(entry);
      return entry;
    },
    drop(id) {
      const entry = find(id);
      cancel(entry);
      vault.remove(`${FOLDER}/${id}`);
      entries.delete(id);
      removed.add(id);
      return entry;
    },
    touch(entry) {
      entry.live = true;
      entry.data.updatedAt = new Date().toISOString();
    },
    flush() {
      for (const entry of entries.values()) if (entry.timer) write(entry);
    },
  };
}
