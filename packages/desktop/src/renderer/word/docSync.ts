import { ClientError, type CocoonClient } from "../client/types.js";
import type { Bridge } from "./bridge.js";
import type { LinkCell } from "./linkState.js";
import type { Turns } from "./turns.js";

export interface DocSyncDeps {
  bridge: Pick<Bridge, "read" | "learn">;
  client: Pick<CocoonClient, "session" | "createSession" | "sendWordDoc">;
  state: LinkCell;
  /** Shared with what writes in Word: a document read before a change and sent after it would undo it in Cocoon. */
  turns: Turns;
  /** The title of a document that has no name yet. */
  untitled: string;
  savedSession: () => string | null;
  saveSession: (id: string) => void;
}

/** The person writes: the document is sent once they rest. */
const REST_MS = 1500;

/** One conversation for one document, and the document sent again each time it changed. */
export function createDocSync(deps: DocSyncDeps) {
  const { bridge, client, state, turns } = deps;
  let lastSent = "";
  let syncing: Promise<void> | null = null;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function openSession(): Promise<string> {
    const { title } = await bridge.read(deps.untitled);
    const known = deps.savedSession();
    if (known) {
      try {
        const session = await client.session(known);
        state.patch({ sessionId: session.id, docId: session.docs.find((doc) => doc.origin === "word")?.id ?? null });
        return session.id;
      } catch (error) {
        // Deleted since, or the file came from another computer: the document starts a new one.
        if (!(error instanceof ClientError) || (error.code !== "not_found" && error.code !== "not_allowed")) throw error;
      }
    }
    return startSession(title);
  }

  async function startSession(title: string): Promise<string> {
    const session = await client.createSession(title);
    deps.saveSession(session.id);
    lastSent = "";
    state.patch({ sessionId: session.id, docId: null, problems: {} });
    return session.id;
  }

  async function sendOnce(): Promise<void> {
    const { sessionId, docId } = state.get();
    if (!sessionId) return;
    const { title, blocks, cut } = await bridge.read(deps.untitled);
    const signature = JSON.stringify([sessionId, title, blocks]);
    if (signature !== lastSent) {
      const doc = await client.sendWordDoc({ sessionId, title, blocks, ...(docId ? { docId } : {}) });
      if (state.get().sessionId !== sessionId) return;
      lastSent = signature;
      if (doc.content.kind === "text") bridge.learn(blocks, doc.content.blocks);
      state.patch({ docId: doc.id });
    }
    state.patch({ title, cut, sync: "current" });
  }

  /** Resolves when Cocoon has the document as it stands now. */
  function sync(): Promise<void> {
    clearTimeout(timer);
    if (syncing) {
      again = true;
      return syncing;
    }
    syncing = (async () => {
      try {
        do {
          again = false;
          await turns(sendOnce);
        } while (again);
      } catch (error) {
        state.patch({ sync: "failed" });
        throw error;
      } finally {
        syncing = null;
      }
    })();
    return syncing;
  }

  function changed(): void {
    clearTimeout(timer);
    timer = setTimeout(() => {
      sync().catch(() => undefined);
    }, REST_MS);
  }

  return { openSession, startSession, sync, changed, stop: () => clearTimeout(timer) };
}
