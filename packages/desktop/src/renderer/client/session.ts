import type { ClientKind, HelloResult } from "@cocoon/shared";
import type { CocoonClient } from "./types.js";

/**
 * Who this page is for the gateway. The window and the browser arrive with a one-time key after
 * the `#`, a phone too, with the conversation it may see; Word has none and asks (`askToJoin`).
 */
const TOKEN = "cocoon.token";

/** Word and a phone come back without a new key, so they keep the token; a tab forgets it when it closes. */
const storeFor = (kind: ClientKind): Storage => (kind === "word" || kind === "phone" ? localStorage : sessionStorage);

export interface PageSession {
  token(): string | null;
  /** Says hello when the address has a key. `out`: no key that works and no token, the person must open the page again. */
  start(client: CocoonClient): Promise<"in" | "out">;
  keep(hello: HelloResult): void;
  forget(): void;
}

/** Takes the key out of the address at once: it must not stay in the history, a screenshot or a shared link. */
function takeKey(): string | null {
  const values = new URLSearchParams(location.hash.replace(/^#/, ""));
  const key = values.get("k");
  if (!key) return null;
  const sessionId = values.get("s");
  history.replaceState(null, "", `${location.pathname}${location.search}#/${sessionId ? `s/${encodeURIComponent(sessionId)}` : ""}`);
  return key;
}

export function createPageSession(kind: ClientKind, name: string): PageSession {
  const store = storeFor(kind);
  let token: string | null = null;
  try {
    token = store.getItem(TOKEN);
  } catch {
    // Storage can be closed (private windows): the token then lives as long as the page.
  }
  const keep = (next: string | null): void => {
    token = next;
    try {
      if (next) store.setItem(TOKEN, next);
      else store.removeItem(TOKEN);
    } catch {
      // Same as above.
    }
  };
  const key = takeKey();

  return {
    token: () => token,
    async start(client) {
      if (!key) return token ? "in" : "out";
      try {
        keep((await client.hello(key, kind, name)).token);
        return "in";
      } catch (error) {
        // A key serves once: a page read again with its old address still has its token.
        if (token) return "in";
        if ((error as { code?: string }).code === "offline") throw error;
        return "out";
      }
    },
    keep: (hello) => keep(hello.token),
    forget: () => keep(null),
  };
}

const EVERY_MS = 1000;

/** Word: shows a code, then waits for a yes on the computer. `null` when it is refused or given up. */
export async function askToJoin(
  client: CocoonClient, input: { kind: ClientKind; name: string; onCode: (code: string) => void; signal?: AbortSignal; everyMs?: number },
): Promise<HelloResult | null> {
  const asked = await client.ask(input.kind, input.name);
  input.onCode(asked.code);
  while (!input.signal?.aborted) {
    const state = await client.askState(asked.id, asked.secret).catch((error: { code?: string }) => {
      // Cocoon can be starting again: the question still stands.
      if (error.code === "offline") return { status: "waiting" as const };
      throw error;
    });
    if (state.status === "accepted") return { token: state.token, device: state.device };
    if (state.status === "refused") return null;
    await new Promise((done) => setTimeout(done, input.everyMs ?? EVERY_MS));
  }
  return null;
}
