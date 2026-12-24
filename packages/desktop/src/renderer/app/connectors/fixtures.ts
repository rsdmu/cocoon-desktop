import { DEFAULT_SETTINGS, type AppState, type Connector, type ConnectorId, type ConnectorItem, type GatewayEvent, type LocaleCode } from "@cocoon/shared";
import { ClientError, type CocoonClient } from "../../client/types.js";

/** Connections in every state, for the tests and the page of this area in `dev/`. Never in the product. */
const mails = { en: "Read and search mail", fr: "Lire et chercher des courriels" };
const files = { en: "Read files", fr: "Lire des fichiers" };
const events = { en: "Read events", fr: "Lire les événements" };
const send = { en: "A message to send", fr: "Un message à envoyer" };
const upload = { en: "A file to save there", fr: "Un fichier à y enregistrer" };

const account = (): Connector["capabilities"] => [
  { id: "mail", label: mails, access: "read", enabled: true },
  { id: "files", label: files, access: "read", enabled: true },
  { id: "calendar", label: events, access: "read", enabled: true },
  { id: "send", label: send, access: "write", enabled: true },
  { id: "upload", label: upload, access: "write", enabled: true },
];

function connectors(): Connector[] {
  const description = { en: "", fr: "" };
  return [
    { id: "google_workspace", name: "Google Workspace", description, state: "off", readOnly: true, capabilities: account(), hosts: ["accounts.google.com", "gmail.googleapis.com", "www.googleapis.com"] },
    {
      id: "microsoft_365", name: "Microsoft 365", description, state: "needs_setup", readOnly: true, capabilities: account(), hosts: ["login.microsoftonline.com", "graph.microsoft.com"],
      setup: [
        { key: "clientId", label: { en: "Application number", fr: "Numéro de l’application" }, help: { en: "Your administrator finds it on the page of the registered application.", fr: "Votre administrateur le trouve sur la page de l’application inscrite." }, secret: false, required: true, filled: false },
        { key: "secret", label: { en: "Secret value", fr: "Valeur secrète" }, help: { en: "Made with the application.", fr: "Créée avec l’application." }, secret: true, required: true, filled: true },
      ],
    },
    { id: "browser", name: "Web pages", description, state: "off", readOnly: true, capabilities: [{ id: "page", label: { en: "Read a page you give", fr: "Lire une page que vous donnez" }, access: "read", enabled: true }], hosts: [] },
  ];
}

export function items(id: ConnectorId, now = Date.now()): ConnectorItem[] {
  const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
  if (id === "browser") return [{ id: "https://www.quebec.ca/", connectorId: id, kind: "page", title: "quebec.ca", subtitle: "https://www.quebec.ca/" }];
  return [
    { id: "m1", connectorId: id, kind: "email", title: "Budget 2027, dernière version", subtitle: "Lucie Tremblay", date: at(-3) },
    { id: "f1", connectorId: id, kind: "file", title: "Budget des travaux.xlsx", subtitle: "Finances", date: at(-50) },
    { id: "e1", connectorId: id, kind: "event", title: "Rencontre sur le budget avec toute l’équipe des finances", subtitle: "Salle 204", date: at(26) },
    { id: "m2", connectorId: id, kind: "email", title: "Re: Budget des écoles", subtitle: "Marc Gagnon", date: at(-300) },
  ];
}

export interface FakeOptions {
  locale?: LocaleCode;
  theme?: "light" | "dark";
  me?: AppState["me"]["kind"];
  /** Replaces a method: a failure, a slow answer. */
  over?: Partial<CocoonClient>;
  change?: (list: Connector[]) => void;
}

export interface Fake { client: CocoonClient; set: (id: ConnectorId, values: Partial<Connector>) => Connector }

/** Answers for the connections only; any other route fails, as one that is not allowed. */
export function fakeClient({ locale = "en", theme = "light", me = "desktop", over = {}, change }: FakeOptions = {}): Fake {
  const list = connectors();
  change?.(list);
  let tell: (event: GatewayEvent) => void = () => undefined;
  const set = (id: ConnectorId, values: Partial<Connector>): Connector => {
    const at = list.findIndex((one) => one.id === id);
    list[at] = { ...list[at], ...values };
    tell({ type: "connector", connector: list[at] });
    return list[at];
  };
  const get = (id: ConnectorId) => list.find((one) => one.id === id)!;
  const soon = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
  const signIns: Record<string, Connector["signIn"]> = {
    google_workspace: { url: "https://accounts.google.com/o/oauth2/v2/auth", expiresAt: soon(10) },
    microsoft_365: { url: "https://microsoft.com/devicelogin", code: "HF7KQ2MRD", expiresAt: soon(15) },
  };
  const mine: Partial<CocoonClient> = {
    state: async () => ({
      version: "0", settings: { ...DEFAULT_SETTINGS, locale, theme }, sessions: [], connectors: [...list], plugins: [], devices: [], grants: [], examples: [],
      model: { ready: true } as AppState["model"],
      me: { deviceId: "d", kind: me, scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } },
      host: { nativePicker: false, pdf: false, reveal: false },
    }),
    events: (onEvent, onLink) => { tell = onEvent; onLink("on"); return () => undefined; },
    connectors: async () => [...list],
    connect: async (id) => (id === "browser" ? set(id, { state: "on" }) : set(id, { state: "signing_in", signIn: signIns[id], error: undefined })),
    cancelConnect: async (id) => set(id, { state: "off", signIn: undefined }),
    disconnect: async (id) => set(id, { state: "off", account: undefined, lastUsedAt: undefined }),
    setupConnector: async (id, values) => set(id, { state: "off", setup: get(id).setup?.map((field) => ({ ...field, filled: field.filled || field.key in values })) }),
    patchConnector: async (id, { readOnly, capabilities }) => set(id, {
      readOnly: readOnly ?? get(id).readOnly,
      capabilities: get(id).capabilities.map((one) => ({ ...one, enabled: capabilities?.[one.id] ?? one.enabled })),
    }),
    connectorItems: async (id, query, kind) => items(id).filter((one) => id === "browser" || ((!kind || one.kind === kind) && one.title.toLowerCase().includes(query.toLowerCase()))),
    ...over,
  };
  const client = new Proxy(mine, {
    get: (from, name) => Reflect.get(from, name) ?? (async () => { throw new ClientError("not_allowed", { en: "Not here", fr: "Pas ici" }); }),
  }) as CocoonClient;
  return { client, set };
}
