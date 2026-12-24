import type { Bus, SessionsPort } from "../ports.js";
import { missing, put, titleFrom, worthTelling } from "./record.js";
import type { SessionStore } from "./store.js";
import type { SessionView } from "./view.js";

type Messages = Pick<SessionsPort, "putMessage" | "getMessage" | "putChangeSet" | "putApproval">;

/** What is said in a conversation, and what hangs on it: proposals and approvals. */
export function createMessages({ store, view, bus }: { store: SessionStore; view: SessionView; bus: Bus }): Messages {
  return {
    putMessage(message) {
      const entry = store.findLate(message.sessionId);
      if (!entry) return;
      const { data } = entry;
      const copy = structuredClone(message);
      const before = put(data.messages, copy);
      if (!data.named && !data.title && copy.role === "user") data.title = titleFrom(copy);
      if (!worthTelling(before, copy)) {
        store.writeSoon(entry);
        return;
      }
      store.touch(entry);
      if (copy.status === "streaming" && before) store.writeSoon(entry);
      else store.write(entry);
      bus.emit({ type: "message", message: structuredClone(copy) });
      if (!before || before.status !== copy.status) view.tell(data);
    },

    getMessage(id) {
      for (const { data } of store.all()) {
        const message = data.messages.find((item) => item.id === id);
        if (message) return structuredClone(message);
      }
      throw missing("message");
    },

    putChangeSet(changeSet) {
      const entry = store.findLate(changeSet.sessionId);
      if (!entry) return;
      put(entry.data.changeSets, structuredClone(changeSet));
      store.touch(entry);
      store.write(entry);
      bus.emit({ type: "changes", sessionId: entry.data.id, changeSet: structuredClone(changeSet) });
    },

    putApproval(approval) {
      const entry = store.findLate(approval.sessionId);
      if (!entry) return;
      put(entry.data.approvals, structuredClone(approval));
      store.touch(entry);
      store.write(entry);
      bus.emit({ type: "approval", approval: structuredClone(approval) });
    },
  };
}
