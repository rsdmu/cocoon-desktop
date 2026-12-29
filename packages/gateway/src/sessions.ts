import { newId, type ClientKind, type DocSummary } from "@cocoon/shared";
import type { Bus, SessionsPort, SettingsPort, Vault } from "./ports.js";
import { createMessages } from "./sessions/messages.js";
import { bad, oneLine, titleFrom, type Stored } from "./sessions/record.js";
import { createRetention } from "./sessions/retention.js";
import { createStore } from "./sessions/store.js";
import { createView } from "./sessions/view.js";

const USED_MS = 3_600_000;
const ORIGINS: ClientKind[] = ["desktop", "browser", "word", "phone"];

export function createSessions({
  vault,
  bus,
  settings,
  docSummary,
  dropDoc,
}: {
  vault: Vault;
  bus: Bus;
  settings: SettingsPort;
  docSummary: (id: string) => DocSummary | null;
  dropDoc: (id: string) => void;
}): SessionsPort & {
  /** Writes what still waits. Call it before the app closes. */
  flush(): void;
  /** Call it last, when the app closes: writes, or forgets everything when the person keeps nothing. */
  dispose(): void;
} {
  const store = createStore(vault);
  const view = createView({ bus, docSummary });
  const { dropOrphan, ...retention } = createRetention({ store, bus, settings, dropDoc });

  return {
    ...createMessages({ store, view, bus }),
    ...retention,
    flush: store.flush,

    list(query) {
      return view
        .search(store.all().map((entry) => entry.data), query)
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
        .map(view.summary);
    },

    remembers: (id) => store.find(id).data.memory !== false,
    remembered: () => store.all().map(({ data }) => data).filter(({ memory }) => memory !== false),

    create({ title, origin, memory }) {
      if (title !== undefined && typeof title !== "string") throw bad("The title must be text.", "Le titre doit être du texte.");
      const now = new Date().toISOString();
      const given = oneLine(title ?? "").slice(0, 200);
      const data: Stored = {
        version: 1,
        id: newId("s"),
        title: given,
        named: given !== "",
        createdAt: now,
        updatedAt: now,
        origin: ORIGINS.includes(origin) ? origin : "desktop",
        pinned: false,
        ...(memory === false ? { memory } : {}),
        activeDocId: null,
        docIds: [],
        messages: [],
        changeSets: [],
        approvals: [],
      };
      store.add(data);
      view.tell(data);
      return view.detail(data);
    },

    get: (id) => view.detail(store.find(id).data),

    patch(id, values) {
      const entry = store.find(id);
      const { data } = entry;
      const { title, pinned, activeDocId } = values;
      if (title !== undefined && typeof title !== "string") throw bad("The title must be text.", "Le titre doit être du texte.");
      if (pinned !== undefined && typeof pinned !== "boolean") throw bad("Pinned is yes or no.", "Épinglé : oui ou non.");
      if (activeDocId !== undefined && activeDocId !== null && !data.docIds.includes(activeDocId)) {
        throw bad("This document does not belong to this request.", "Ce document ne fait pas partie de cette demande.");
      }
      if (title !== undefined) {
        const given = oneLine(title).slice(0, 200);
        const first = data.messages.find((message) => message.role === "user");
        data.named = given !== "";
        data.title = given || (first ? titleFrom(first) : "");
      }
      if (pinned !== undefined) data.pinned = pinned;
      if (activeDocId !== undefined) data.activeDocId = activeDocId;
      entry.live = true;
      store.write(entry);
      return view.tell(data);
    },

    used(id) {
      const entry = store.all().find(({ data }) => data.id === id);
      // A document is written at each word: once an hour is enough to say that it was used today.
      if (!entry || (entry.live && Date.now() - Date.parse(entry.data.updatedAt) < USED_MS)) return;
      store.touch(entry);
      store.write(entry);
      view.tell(entry.data);
    },

    attachDoc(sessionId, docId) {
      const entry = store.find(sessionId);
      const { data } = entry;
      if (!data.docIds.includes(docId)) data.docIds.push(docId);
      data.activeDocId = docId;
      store.touch(entry);
      store.write(entry);
      view.tell(data);
    },

    detachDoc(sessionId, docId) {
      const entry = store.find(sessionId);
      const { data } = entry;
      if (!data.docIds.includes(docId)) return;
      data.docIds = data.docIds.filter((id) => id !== docId);
      if (data.activeDocId === docId) data.activeDocId = data.docIds.at(-1) ?? null;
      entry.live = true;
      store.write(entry);
      dropOrphan(docId);
      view.tell(data);
    },
  };
}
