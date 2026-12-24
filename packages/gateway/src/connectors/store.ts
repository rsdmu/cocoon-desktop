import type { ConnectorId } from "@cocoon/shared";
import type { Vault } from "../ports.js";
import type { Tokens } from "./types.js";

export interface ConnectorRecord {
  /** Browser only: an account is on when it has tokens. */
  on: boolean;
  readOnly: boolean;
  /** Capabilities the person turned off. */
  turnedOff: string[];
  setup: Record<string, string>;
  tokens: Tokens | null;
  /** The provider refused the last refresh: the person must sign in again. */
  signInEnded: boolean;
  account?: string;
  lastUsedAt?: string;
}

const EMPTY: ConnectorRecord = { on: false, readOnly: true, turnedOff: [], setup: {}, tokens: null, signInEnded: false };

export interface ConnectorStore {
  get(id: ConnectorId): ConnectorRecord;
  update(id: ConnectorId, values: Partial<ConnectorRecord>): ConnectorRecord;
}

/** Tokens and setup values live only here, sealed by the vault. */
export function createConnectorStore(vault: Pick<Vault, "read" | "write">): ConnectorStore {
  const get = (id: ConnectorId): ConnectorRecord => ({
    ...structuredClone(EMPTY),
    ...(vault.read<Partial<ConnectorRecord>>(`connectors/${id}`) ?? {}),
  });
  return {
    get,
    update(id, values) {
      const next = { ...get(id), ...values };
      vault.write(`connectors/${id}`, next);
      return next;
    },
  };
}
