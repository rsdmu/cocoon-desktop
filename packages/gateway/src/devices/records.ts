import { randomInt } from "node:crypto";
import { newId, type ClientKind, type Device, type DeviceScope } from "@cocoon/shared";
import type { Bus, Vault } from "../ports.js";
import { NOTHING } from "./scopes.js";
import { HOUR, isId, matches, newSecret, requestEnded, SECOND, sha256 } from "./secrets.js";

/**
 * The devices known now. All but the window are also kept in the vault, so that a tab, a pane and a
 * phone find their way back when Cocoon starts again.
 */

const LIFE: Partial<Record<ClientKind, number>> = { word: 90 * 24 * HOUR, browser: 12 * HOUR, phone: 12 * HOUR };
/** Counted again at each use. A phone ends at its hour, used or not. */
const SLIDING: ReadonlySet<ClientKind> = new Set(["word", "browser"]);
const WRITE_EVERY = 30 * SECOND;

export interface Entry {
  device: Device;
  tokenHash: Buffer | null;
  /** What it gets once accepted. */
  scope: DeviceScope;
  /** Null once accepted. */
  waitsUntil: number | null;
  writtenAt: number;
}

interface StoredDevice {
  device: Device;
  tokenSha256: string;
}

export interface Records {
  all(): Entry[];
  /** Throws `not_found`. */
  get(id: string): Entry;
  find(id: string): Entry | undefined;
  byToken(token: string): Entry | null;
  add(input: { kind: ClientKind; name: string; scope: DeviceScope; waitsUntil: number | null }): Entry;
  accept(entry: Entry): void;
  giveToken(entry: Entry): string;
  touch(entry: Entry): void;
  setOnline(entry: Entry, online: boolean): void;
  save(entry: Entry): void;
  tell(entry: Entry): void;
  end(entry: Entry): void;
  sweep(): void;
  flush(): void;
}

export const copyOf = (entry: Entry): Device => ({
  ...entry.device,
  scope: { ...entry.device.scope },
  ...(entry.device.asks ? { asks: { ...entry.device.asks } } : {}),
});

export function createRecords(deps: { vault: Vault; bus: Bus; now: () => number; onEnd: (entry: Entry) => void }): Records {
  const { vault, bus, now, onEnd } = deps;
  const entries = restore(vault, now());
  const iso = (at: number): string => new Date(at).toISOString();
  const remembered = (kind: ClientKind): boolean => LIFE[kind] !== undefined;
  const expiry = (kind: ClientKind): string | null => (LIFE[kind] === undefined ? null : iso(now() + LIFE[kind]));

  /** The same four digits on both screens, never the same for two devices that wait. */
  function newCode(): string {
    const taken = new Set([...entries.values()].filter((e) => e.waitsUntil !== null).map((e) => e.device.code));
    let code: string;
    do code = String(randomInt(10_000)).padStart(4, "0");
    while (taken.has(code));
    return code;
  }

  const records: Records = {
    all: () => [...entries.values()],
    find: (id) => (isId(id) ? entries.get(id) : undefined),
    get(id) {
      const entry = records.find(id);
      if (!entry) throw requestEnded();
      return entry;
    },
    byToken(token) {
      let found: Entry | null = null;
      for (const entry of entries.values()) if (entry.tokenHash && matches(entry.tokenHash, token)) found = entry;
      return found;
    },
    add({ kind, name, scope, waitsUntil }) {
      const at = iso(now());
      const state: Pick<Device, "status" | "scope" | "asks" | "expiresAt"> =
        waitsUntil === null
          ? { status: "connected", scope, expiresAt: expiry(kind) }
          : { status: "waiting", scope: NOTHING, asks: scope, expiresAt: iso(waitsUntil) };
      const device: Device = { id: newId("dev"), kind, name, code: newCode(), createdAt: at, lastSeenAt: at, ...state };
      const entry: Entry = { device, tokenHash: null, scope, waitsUntil, writtenAt: 0 };
      entries.set(device.id, entry);
      return entry;
    },
    accept(entry) {
      const { device, scope } = entry;
      entry.waitsUntil = null;
      delete device.asks;
      Object.assign(device, { status: "connected", scope, lastSeenAt: iso(now()), expiresAt: expiry(device.kind) });
    },
    giveToken(entry) {
      const token = newSecret();
      entry.tokenHash = sha256(token);
      return token;
    },
    touch(entry) {
      entry.device.lastSeenAt = iso(now());
      if (entry.waitsUntil !== null) return;
      if (SLIDING.has(entry.device.kind)) entry.device.expiresAt = expiry(entry.device.kind);
      if (now() - entry.writtenAt >= WRITE_EVERY) records.save(entry);
    },
    setOnline(entry, online) {
      const status = online ? "connected" : "offline";
      const changed = entry.device.status !== status;
      entry.device.status = status;
      records.touch(entry);
      if (changed) records.tell(entry);
    },
    save(entry) {
      const { device, tokenHash, waitsUntil } = entry;
      if (!remembered(device.kind) || !tokenHash || waitsUntil !== null) return;
      entry.writtenAt = now();
      const stored: StoredDevice = { device, tokenSha256: tokenHash.toString("hex") };
      vault.write(`devices/${device.id}`, stored);
    },
    tell: (entry) => bus.emit({ type: "device", device: copyOf(entry) }),
    end(entry) {
      const { id, kind } = entry.device;
      entries.delete(id);
      entry.tokenHash = null;
      entry.device.status = "revoked";
      if (remembered(kind)) vault.remove(`devices/${id}`);
      onEnd(entry);
      records.tell(entry);
    },
    sweep() {
      for (const entry of records.all()) {
        const until = entry.waitsUntil ?? (entry.device.expiresAt ? Date.parse(entry.device.expiresAt) : Infinity);
        if (until <= now()) records.end(entry);
      }
    },
    flush() {
      for (const entry of records.all()) if (entry.device.lastSeenAt > iso(entry.writtenAt)) records.save(entry);
    },
  };
  return records;
}

function restore(vault: Vault, at: number): Map<string, Entry> {
  const entries = new Map<string, Entry>();
  for (const name of vault.list("devices")) {
    const stored = vault.read<StoredDevice>(name);
    const expires = Date.parse(stored?.device?.expiresAt ?? "");
    if (!stored || !/^[0-9a-f]{64}$/.test(stored.tokenSha256) || !(expires > at)) {
      vault.remove(name);
      continue;
    }
    entries.set(stored.device.id, {
      device: { ...stored.device, status: "offline" },
      tokenHash: Buffer.from(stored.tokenSha256, "hex"),
      scope: stored.device.scope,
      waitsUntil: null,
      writtenAt: at,
    });
  }
  return entries;
}
