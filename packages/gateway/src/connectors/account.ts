import type { Approval, Connector, LocaleCode } from "@cocoon/shared";
import { isGranted, isOn, isReady, scopesFor, statusOf } from "./access.js";
import { createHttp } from "./http.js";
import { createReading } from "./reading.js";
import { createSending } from "./sending.js";
import { mergeSetup } from "./setup.js";
import { createSignInDesk } from "./signIn.js";
import type { ConnectorStore } from "./store.js";
import { createTokenKeeper } from "./tokens.js";
import {
  capabilityOff,
  fail,
  off,
  switched,
  type AuthContext,
  type CapabilitySpec,
  type Connection,
  type FetchLike,
  type Limits,
  type Provider,
  type Tokens,
} from "./types.js";

export interface AccountDeps {
  store: ConnectorStore;
  limits: Limits;
  fetch: FetchLike;
  openExternal: (url: string) => Promise<void>;
  approval: (id: string) => Approval | null;
  locale: () => LocaleCode;
  changed: () => void;
}

/** A provider with a person's account behind it. */
export function createAccount(provider: Provider, deps: AccountDeps): Connection {
  const { store, changed } = deps;
  const { id, name } = provider;
  const closing = new AbortController();
  const http = createHttp({ name, fetch: deps.fetch, endpoints: provider.endpoints, fileHosts: provider.fileHosts, closing: closing.signal });
  const context = (): AuthContext => ({ name, http, limits: deps.limits, setup: store.get(id).setup });
  const keeper = createTokenKeeper({ provider, store, context, ended: changed });
  const desk = createSignInDesk({ provider, context, openExternal: deps.openExternal, accept, changed });
  const status = () => statusOf(provider, store.get(id), { signingIn: desk.current() !== null, problem: desk.problem() });

  async function accept(tokens: Tokens, scopes: string[], stillWanted: () => boolean): Promise<void> {
    const asked = provider.capabilities.filter((spec) => scopes.includes(spec.scope));
    const refused = asked.filter((spec) => !isGranted(spec, tokens)).map((spec) => spec.id);
    if (asked.length > 0 && refused.length === asked.length) {
      throw fail(
        "not_allowed",
        `${name} gave no access. Sign in again and leave the boxes ticked.`,
        `${name} n’a donné aucun accès. Connectez-vous de nouveau et laissez les cases cochées.`,
      );
    }
    const headers = { authorization: `Bearer ${tokens.accessToken}` };
    // The account works even when its name cannot be read.
    const account = await provider.auth.whoIs((url) => http.send(url, { headers, timeoutMs: deps.limits.requestMs })).catch(() => "");
    if (!stillWanted()) return;
    keeper.reset();
    // What the person did not tick on the page is turned off here too.
    const turnedOff = [...new Set([...store.get(id).turnedOff, ...refused])];
    store.update(id, { tokens, account: account || undefined, signInEnded: false, turnedOff });
  }

  function forget(setup = store.get(id).setup): void {
    desk.cancel();
    keeper.reset();
    store.update(id, { setup, tokens: null, signInEnded: false, account: undefined });
  }

  function use(wanted: (spec: CapabilitySpec) => boolean): CapabilitySpec[] {
    const at = store.get(id);
    const { state } = status();
    // While a new sign-in is open, the account still works with what it has.
    if (state !== "on" && !(state === "signing_in" && at.tokens)) throw off(name);
    const allowed = provider.capabilities.filter((spec) => wanted(spec) && isOn(spec, at));
    if (allowed.length === 0) throw capabilityOff(name);
    return allowed;
  }

  const reading = createReading({ provider, use, call: keeper.call });
  const act = createSending({
    provider,
    assertAllowed(action) {
      if (store.get(id).readOnly) {
        throw fail("not_allowed", `${name} is set to read only. Nothing was sent.`, `${name} est en lecture seule. Rien n’a été envoyé.`);
      }
      use((spec) => spec.action === action);
    },
    prepare: keeper.fresh,
    call: keeper.call,
    approval: deps.approval,
    locale: deps.locale,
  });

  return {
    view: () => describe(provider, deps.store, status(), desk.current()),
    setup(values) {
      const before = store.get(id).setup;
      const next = mergeSetup(provider.setup, before, values);
      // Tokens belong to the application that asked for them.
      if (provider.setup.some((field) => next[field.key] !== before[field.key])) forget(next);
    },
    async connect() {
      const at = store.get(id);
      if (!isReady(provider, at)) {
        throw fail("bad_request", `Fill in the setup values of ${name} first.`, `Remplissez d’abord les valeurs de configuration de ${name}.`);
      }
      if (status().state !== "on") await desk.start(scopesFor(provider, at));
    },
    cancel: desk.cancel,
    async disconnect() {
      const before = context();
      const { tokens } = store.get(id);
      forget();
      changed();
      const advice = tokens ? await provider.auth.revoke?.(before, tokens) : null;
      if (advice && !store.get(id).tokens) desk.setProblem({ words: advice, failed: false });
    },
    patch({ readOnly, capabilities }) {
      const at = store.get(id);
      const turnedOff = switched(at.turnedOff, provider.capabilities.map((spec) => spec.id), capabilities);
      store.update(id, { turnedOff, readOnly: readOnly ?? at.readOnly });
      desk.setProblem(null);
    },
    items: (query, kind) => reading.search(query, kind),
    read: ({ itemId, query }, signal) => (itemId === undefined ? reading.firstOf(query, signal) : reading.item(itemId, signal)),
    act,
    dispose() {
      desk.cancel();
      keeper.reset();
      closing.abort();
    },
  };
}

function describe(
  provider: Provider,
  store: ConnectorStore,
  status: Pick<Connector, "state" | "error">,
  signIn: { url: string; code?: string; expiresAt: number } | null,
): Connector {
  const at = store.get(provider.id);
  return {
    id: provider.id,
    name: provider.name,
    description: provider.description,
    ...status,
    account: at.tokens ? at.account : undefined,
    readOnly: at.readOnly,
    capabilities: provider.capabilities.map(({ id, label, access }) => ({ id, label, access, enabled: !at.turnedOff.includes(id) })),
    hosts: [...new Set(provider.endpoints.map((url) => new URL(url).host)), ...provider.fileHosts],
    signIn: signIn ? { url: signIn.url, code: signIn.code, expiresAt: new Date(signIn.expiresAt).toISOString() } : undefined,
    setup: provider.setup.map(({ key, label, help, secret, required }) => ({ key, label, help, secret, required, filled: Boolean(at.setup[key]) })),
    lastUsedAt: at.lastUsedAt,
  };
}
