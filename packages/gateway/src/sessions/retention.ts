import type { Bus, SessionsPort, SettingsPort } from "../ports.js";
import { isRunning, type Stored } from "./record.js";
import type { SessionStore } from "./store.js";

const DAY = 86_400_000;

type Retention = Pick<SessionsPort, "remove" | "removeAll" | "sweep" | "sessionOfDoc"> & {
  dropOrphan(docId: string): void;
  dispose(): void;
};

/** How long conversations live, and the documents that go with them. */
export function createRetention({
  store,
  bus,
  settings,
  dropDoc,
}: {
  store: SessionStore;
  bus: Bus;
  settings: SettingsPort;
  dropDoc: (id: string) => void;
}): Retention {
  const holders = (docId: string): Stored[] =>
    store
      .all()
      .map((entry) => entry.data)
      .filter((data) => data.docIds.includes(docId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const dropOrphan = (docId: string): void => {
    if (holders(docId).length > 0) return;
    try {
      dropDoc(docId);
    } catch (error) {
      console.error("[sessions] a document could not be dropped", error);
    }
  };

  const remove = (id: string): void => {
    const { data } = store.drop(id);
    data.docIds.forEach(dropOrphan);
    bus.emit({ type: "session_deleted", sessionId: id });
  };

  const removeAll = (): void => store.all().forEach((entry) => remove(entry.data.id));

  return {
    remove,
    removeAll,
    dropOrphan,
    sessionOfDoc: (docId) => holders(docId)[0]?.id ?? null,
    sweep() {
      const days = settings.get().keepHistoryDays;
      if (days === null) return;
      const limit = Date.now() - days * DAY;
      for (const entry of store.all()) {
        const { data } = entry;
        const old = days === 0 ? !entry.live : Date.parse(data.updatedAt) < limit;
        if (old && !isRunning(data)) remove(data.id);
      }
    },

    dispose() {
      if (settings.get().keepHistoryDays === 0) removeAll();
      else store.flush();
    },
  };
}
