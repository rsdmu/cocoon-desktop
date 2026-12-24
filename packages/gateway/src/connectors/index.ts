import type { Approval, Connector, ConnectorId } from "@cocoon/shared";
import type { Bus, ConnectorsPort, HostPort, SettingsPort, Vault } from "../ports.js";
import { createAccount } from "./account.js";
import { createBrowserReader, type BrowserReader } from "./browser.js";
import { createProviders, type EndpointOverrides } from "./registry.js";
import { createConnectorStore } from "./store.js";
import { LIMITS, badItem, fail, type Connection, type FetchLike, type Limits } from "./types.js";
import { createWebPages } from "./webPages.js";

export interface ConnectorsDeps {
  vault: Pick<Vault, "read" | "write">;
  bus: Bus;
  host: Pick<HostPort, "openExternal">;
  approvals: { get(id: string): Approval | null };
  /** For the language of `resultText`. English without it. */
  settings?: Pick<SettingsPort, "get">;
  fetch?: FetchLike;
  endpoints?: EndpointOverrides;
  limits?: Partial<Limits>;
  browser?: BrowserReader;
}

const MAX_QUERY = 2048;

function checkQuery(query: unknown): string {
  if (typeof query !== "string" || query.length > MAX_QUERY) throw badItem();
  return query.trim();
}

export function createConnectors(deps: ConnectorsDeps): ConnectorsPort {
  const store = createConnectorStore(deps.vault);
  const connections = new Map<ConnectorId, Connection>();
  for (const provider of createProviders(deps.endpoints)) {
    connections.set(
      provider.id,
      createAccount(provider, {
        store,
        limits: { ...LIMITS, ...deps.limits },
        fetch: deps.fetch ?? fetch,
        openExternal: (url) => deps.host.openExternal(url),
        approval: (id) => deps.approvals.get(id),
        locale: () => deps.settings?.get().locale ?? "en",
        changed: () => announce(provider.id),
      }),
    );
  }
  connections.set("browser", createWebPages(deps.browser ?? createBrowserReader(deps.fetch ? { fetch: deps.fetch } : {}), store));

  function find(id: ConnectorId): Connection {
    const connection = connections.get(id);
    if (!connection) throw fail("not_found", "This connection does not exist.", "Cette connexion n’existe pas.");
    return connection;
  }

  /** Tells every client, and gives the answer to the one that asked. */
  function announce(id: ConnectorId): Connector {
    const connector = find(id).view();
    deps.bus.emit({ type: "connector", connector });
    return connector;
  }

  async function used<T>(id: ConnectorId, work: Promise<T>): Promise<T> {
    const result = await work;
    store.update(id, { lastUsedAt: new Date().toISOString() });
    announce(id);
    return result;
  }

  return {
    list: () => [...connections.values()].map((connection) => connection.view()),
    setup(id, values) {
      if (typeof values !== "object" || values === null) throw badItem();
      find(id).setup(values);
      return announce(id);
    },
    async connect(id) {
      await find(id).connect();
      return announce(id);
    },
    cancel(id) {
      find(id).cancel();
      return announce(id);
    },
    async disconnect(id) {
      await find(id).disconnect();
      return announce(id);
    },
    patch(id, values) {
      if (values.readOnly !== undefined && typeof values.readOnly !== "boolean") throw badItem();
      find(id).patch(values);
      return announce(id);
    },
    items: async (id, query, kind) => used(id, find(id).items(checkQuery(query), kind || undefined)),
    async read({ connectorId, itemId, query }, signal) {
      const wanted = { itemId: itemId === undefined ? undefined : checkQuery(itemId), query: checkQuery(query ?? "") };
      return used(connectorId, find(connectorId).read(wanted, signal));
    },
    act: async (input) => used(input.connectorId, find(input.connectorId).act(input)),
    async dispose() {
      for (const connection of connections.values()) connection.dispose();
    },
  };
}
