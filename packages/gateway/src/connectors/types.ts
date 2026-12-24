import type { Bilingual, Citation, Connector, ConnectorId, ConnectorItem, ErrorCode } from "@cocoon/shared";
import { GatewayError, type ConnectorsPort } from "../ports.js";

export type ItemKind = Exclude<ConnectorItem["kind"], "page">;
export type ActionName = "send_email" | "upload_file";
export type FetchLike = typeof fetch;

export interface Limits {
  /** One request, its body included. */
  requestMs: number;
  /** A send may carry a file: it gets longer before its answer is called lost. */
  sendMs: number;
  /** Least time between two questions of the device-code flow. */
  minPollMs: number;
  /** How long the page of Google may stay open. */
  signInMs: number;
}

export const LIMITS: Limits = { requestMs: 15_000, sendMs: 60_000, minPollMs: 1_000, signInMs: 10 * 60_000 };

export const MAX_ITEMS = 25;
export const MAX_TEXT_BYTES = 200 * 1024;

export interface CapabilitySpec {
  id: string;
  label: Bilingual;
  access: "read" | "write";
  kind?: ItemKind;
  action?: ActionName;
  /** Asked at sign-in, only when the capability is on. */
  scope: string;
  /** Wider scopes that give the same right. */
  coveredBy?: string[];
}

export interface SetupField {
  key: string;
  label: Bilingual;
  help: Bilingual;
  secret: boolean;
  required: boolean;
  pattern: RegExp;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
  scopes: string[];
}

export interface OutFile {
  name: string;
  mimeType: string;
  bytes: Buffer;
}

export interface OutMail {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  attachments: OutFile[];
}

export interface Reply {
  status: number;
  bytes: Buffer;
  /** The answer was longer than what was asked for. */
  cut: boolean;
}

export interface CallInit {
  method?: "GET" | "POST" | "PUT";
  headers?: Record<string, string>;
  body?: string | Buffer;
  signal?: AbortSignal;
  /** Stop reading after this many bytes; the rest is cut. */
  maxBytes?: number;
}

/** A request with the account's token. Only answers in the 200s come back. */
export type Call = (url: string, init?: CallInit) => Promise<Reply>;

export interface Reading {
  title: string;
  location: string;
  text: string;
}

/** One kind of thing in an account: how to find it and how to read it. */
export interface Source {
  search(call: Call, words: string, limit: number): Promise<ConnectorItem[]>;
  read(call: Call, id: string): Promise<Reading>;
}

/** The only door to the network for one account. `once`: a request that acts, never repeated. */
export interface Http {
  send(url: string, init: CallInit & { timeoutMs: number; once?: boolean }): Promise<Reply>;
}

export interface SignIn {
  url: string;
  code?: string;
  expiresAt: number;
  /** Resolves with the tokens; rejects with a `GatewayError` in words, or `Cancelled`. */
  done: Promise<Tokens>;
  cancel(): void;
}

export interface AuthContext {
  name: string;
  http: Http;
  limits: Limits;
  setup: Record<string, string>;
}

export interface Auth {
  /** Asked at every sign-in, whatever the capabilities. */
  baseScopes: string[];
  /** Cocoon opens the page itself. False when the person must first read a code. */
  opensPage: boolean;
  start(context: AuthContext, scopes: string[]): Promise<SignIn>;
  /** Throws `RefreshRefused` when the person must sign in again. */
  refresh(context: AuthContext, tokens: Tokens): Promise<Tokens>;
  /** The address of the account, to show it. */
  whoIs(call: Call): Promise<string>;
  /** Only when the provider lets an application close its own access. Null when confirmed, else what to do. */
  revoke?(context: AuthContext, tokens: Tokens): Promise<Bilingual | null>;
}

/** Everything that is particular to one provider. A new one is this object and a line in `registry.ts`. */
export interface Provider {
  id: ConnectorId;
  name: string;
  description: Bilingual;
  /** The addresses it calls, and the hosts it may be sent to for a file (`*.example.com`). */
  endpoints: string[];
  fileHosts: string[];
  capabilities: CapabilitySpec[];
  setup: SetupField[];
  auth: Auth;
  sources: Record<ItemKind, Source>;
  sendMail(call: Call, mail: OutMail): Promise<void>;
  uploadFile(call: Call, file: OutFile): Promise<void>;
}

export type ActInput = Parameters<ConnectorsPort["act"]>[0];
export type PatchInput = Parameters<ConnectorsPort["patch"]>[1];

/** One line of the connections page, with or without an account behind it. */
export interface Connection {
  view(): Connector;
  setup(values: Record<string, string>): void;
  connect(): Promise<void>;
  cancel(): void;
  disconnect(): Promise<void>;
  patch(values: PatchInput): void;
  items(query: string, kind?: string): Promise<ConnectorItem[]>;
  read(wanted: { itemId?: string; query: string }, signal: AbortSignal): Promise<ReadResult>;
  act(input: ActInput): Promise<{ resultText: string }>;
  dispose(): void;
}

export type ReadResult = { text: string; citations: Citation[] };

export function fail(code: ErrorCode, en: string, fr: string): GatewayError {
  return new GatewayError(code, { en, fr });
}

export const off = (name: string): GatewayError =>
  fail("connector_off", `${name} is not connected. Turn it on in Connections.`, `${name} n’est pas connecté. Activez-le dans les connexions.`);

export const capabilityOff = (name: string): GatewayError =>
  fail("not_allowed", `You turned this off for ${name}. Turn it on in Connections.`, `Vous avez désactivé cela pour ${name}. Activez-le dans les connexions.`);

export const badItem = (): GatewayError => fail("bad_request", "This item is not valid.", "Cet élément n’est pas valide.");

export const unreadable = (name: string): GatewayError =>
  fail(
    "unsupported",
    `“${name}” cannot be read from the account. Download it, then open it from this computer.`,
    `«\u202f${name}\u202f» ne peut pas être lu depuis le compte. Téléchargez-le, puis ouvrez-le depuis cet ordinateur.`,
  );

export const cite = (sourcePath: string, fileName: string, location: string, text: string): Citation => ({
  sourcePath,
  fileName,
  location,
  excerpt: text.replace(/\s+/g, " ").slice(0, 240),
});

/** The new list of what is off, after the person moved some switches. */
export function switched(turnedOff: string[], known: string[], values: Record<string, boolean> = {}): string[] {
  const next = new Set(turnedOff);
  for (const [key, enabled] of Object.entries(values)) {
    if (!known.includes(key) || typeof enabled !== "boolean") throw badItem();
    if (enabled) next.delete(key);
    else next.add(key);
  }
  return [...next];
}

/** Ids come back from the interface: they must not be able to change the address they are put in. */
export function safeId(id: string): string {
  if (!/^[A-Za-z0-9_\-=+/.!%@:]{1,1024}$/.test(id) || /^\.+$/.test(id)) {
    throw badItem();
  }
  return encodeURIComponent(id);
}
