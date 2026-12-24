import { GatewayError } from "../ports.js";
import { signInAgain } from "./access.js";
import { LostAnswer, refusal } from "./http.js";
import { RefreshRefused } from "./oauth.js";
import type { ConnectorStore } from "./store.js";
import { off, type AuthContext, type Call, type Provider, type Tokens } from "./types.js";

const REFRESH_EARLY_MS = 2 * 60_000;

export interface TokenKeeper {
  /** Tokens good for a request now, renewed when they are near their end. */
  fresh(): Promise<Tokens>;
  /** `once`: a request that acts. It is never sent again after its answer was lost. */
  call(options?: { signal?: AbortSignal; once?: boolean }): Call;
  /** An answer to an older request must not bring back what was forgotten or replaced. */
  reset(): void;
}

export function createTokenKeeper(input: {
  provider: Provider;
  store: ConnectorStore;
  context: () => AuthContext;
  ended: () => void;
}): TokenKeeper {
  const { provider, store, context } = input;
  const { id, name } = provider;
  let refreshing: Promise<Tokens> | null = null;
  let epoch = 0;

  async function renew(tokens: Tokens): Promise<Tokens> {
    const mine = epoch;
    try {
      const next = await provider.auth.refresh(context(), tokens);
      if (mine !== epoch) throw off(name);
      store.update(id, { tokens: next });
      return next;
    } catch (error) {
      if (!(error instanceof RefreshRefused)) throw error;
      if (mine !== epoch) throw off(name);
      store.update(id, { tokens: null, signInEnded: true });
      input.ended();
      throw new GatewayError("connector_off", signInAgain(name));
    }
  }

  /** Two requests at once share one refresh: Microsoft gives a new lasting token each time. */
  function refresh(tokens: Tokens): Promise<Tokens> {
    if (refreshing) return refreshing;
    const mine: Promise<Tokens> = renew(tokens).finally(() => {
      if (refreshing === mine) refreshing = null;
    });
    refreshing = mine;
    return mine;
  }

  async function fresh(): Promise<Tokens> {
    const { tokens } = store.get(id);
    if (!tokens) throw off(name);
    return tokens.expiresAt - Date.now() > REFRESH_EARLY_MS ? tokens : refresh(tokens);
  }

  return {
    fresh,
    call({ signal, once } = {}) {
      return async (url, init = {}) => {
        const { http, limits } = context();
        let tokens = await fresh();
        for (let attempt = 0; ; attempt += 1) {
          const reply = await http.send(url, {
            ...init,
            headers: { ...init.headers, authorization: `Bearer ${tokens.accessToken}` },
            signal,
            once,
            timeoutMs: once ? limits.sendMs : limits.requestMs,
          });
          if (reply.status >= 200 && reply.status < 300) return reply;
          // A 401 says that nothing was done: asking again with a new token is safe, even to send.
          if (reply.status === 401 && attempt === 0) {
            const latest = store.get(id).tokens;
            tokens = latest && latest.accessToken !== tokens.accessToken ? latest : await refresh(tokens);
            continue;
          }
          if (once && reply.status >= 500) throw new LostAnswer();
          throw refusal(name, reply.status);
        }
      };
    },
    reset() {
      epoch += 1;
      refreshing = null;
    },
  };
}
