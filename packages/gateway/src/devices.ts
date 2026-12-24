import type { ClientKind, PairingOffer } from "@cocoon/shared";
import { createAsks } from "./devices/asks.js";
import { createKeys, type Keys } from "./devices/keys.js";
import { createPhoneDoor, drawQr, type PhoneAddress, type PhoneListener } from "./devices/phoneDoor.js";
import { copyOf, createRecords } from "./devices/records.js";
import { allows, FULL, phoneScope } from "./devices/scopes.js";
import { cleanName, isId, MINUTE, requestEnded, SECOND } from "./devices/secrets.js";
import { hasAddress } from "./network.js";
import { GatewayError, type Bus, type DevicesPort, type Vault } from "./ports.js";

/**
 * Who may talk to the gateway. A screen shows a one-time key, or a person says yes to a code,
 * and gets a token. The parts are in `devices/`; this file says how they work together.
 */

const KEY_LIFE = 60 * SECOND;
const OFFER_LIFE = 5 * MINUTE;
const WAIT_LIFE = 5 * MINUTE;
const SWEEP_EVERY = 5 * SECOND;
const DEFAULT_NAMES: Record<ClientKind, string> = { desktop: "Cocoon", browser: "Web", word: "Word", phone: "Phone" };

export interface DevicesDeps {
  vault: Vault;
  bus: Bus;
  phone: PhoneListener;
  now?: () => number;
  /** False once the computer changed network. */
  isReachable?: (host: string) => boolean;
}

export interface Devices extends DevicesPort {
  /** The computer was locked: phones are disconnected, nobody is there to watch them. */
  lock(): void;
  /** After a restart, opens the listener again when a phone is still allowed. */
  resume(): Promise<boolean>;
  /** Ends what is past its time. Also runs by itself every few seconds. */
  sweep(): void;
  dispose(): void;
}

export function createDevices(deps: DevicesDeps): Devices {
  const now = deps.now ?? Date.now;
  const keys = createKeys(now);
  const asks = createAsks(now);
  const records = createRecords({
    vault: deps.vault,
    bus: deps.bus,
    now,
    onEnd({ device }) {
      asks.refuse(device.id);
      if (device.kind === "phone") door.closeIfUnused();
    },
  });
  const phones = () => records.all().filter((entry) => entry.device.kind === "phone");
  const door = createPhoneDoor({
    listener: deps.phone,
    isReachable: deps.isReachable ?? ((host) => hasAddress(host)),
    isNeeded: () => keys.has("phone") || phones().length > 0,
  });

  /** Ends what is past its time: before every answer, and on the timer. */
  function sweep(): void {
    const keyEnded = keys.sweep();
    for (const id of asks.sweep()) {
      const entry = records.find(id);
      if (entry) records.end(entry);
    }
    records.sweep();
    if (keyEnded) door.closeIfUnused();
  }
  const timer = setInterval(sweep, SWEEP_EVERY);
  timer.unref();

  return {
    allows,
    sweep,

    list() {
      sweep();
      return records.all().map(copyOf).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },

    issueKey(kind, name) {
      if (kind === "phone") throw phoneNeedsConversation();
      sweep();
      return keys.issue({ kind, name: cleanName(name, DEFAULT_NAMES[kind]), scope: FULL, life: KEY_LIFE });
    },

    // The key says what the device is; what the caller claims to be changes nothing.
    hello(key, _kind, name) {
      sweep();
      const { kind, scope, name: givenName } = keys.take(key);
      const waitsUntil = kind === "phone" ? now() + WAIT_LIFE : null;
      const entry = records.add({ kind, name: cleanName(name, givenName), scope, waitsUntil });
      const token = records.giveToken(entry);
      records.save(entry);
      records.tell(entry);
      return { token, device: copyOf(entry) };
    },

    ask(kind, name) {
      sweep();
      if (kind !== "word" && kind !== "browser") throw needsLink();
      asks.checkRoom();
      const entry = records.add({ kind, name: cleanName(name, DEFAULT_NAMES[kind]), scope: FULL, waitsUntil: now() + WAIT_LIFE });
      const { id, code } = entry.device;
      const secret = asks.open(id);
      records.tell(entry);
      return { id, secret, code };
    },

    askState(id, secret) {
      sweep();
      return asks.state(id, secret, () => {
        const entry = records.find(id);
        return entry ? copyOf(entry) : null;
      });
    },

    async pair(sessionId, docId) {
      if (!isId(sessionId) || (docId !== null && !isId(docId))) throw phoneNeedsConversation();
      sweep();
      return door.during((address) => ({
        ...offerPhone(keys, address, sessionId, docId),
        expiresAt: new Date(now() + OFFER_LIFE).toISOString(),
      }));
    },

    decide(id, approved) {
      sweep();
      const entry = records.get(id);
      if (entry.waitsUntil === null) throw requestEnded();
      if (approved !== true) {
        records.end(entry);
        return copyOf(entry);
      }
      records.accept(entry);
      asks.accept(id, () => records.giveToken(entry));
      records.save(entry);
      records.tell(entry);
      return copyOf(entry);
    },

    revoke(id) {
      sweep();
      const entry = records.get(id);
      if (entry.device.kind === "desktop") throw windowStays();
      records.end(entry);
    },

    authenticate(token) {
      sweep();
      const entry = records.byToken(token);
      if (!entry) return null;
      records.touch(entry);
      return copyOf(entry);
    },

    seen(deviceId, online) {
      const entry = records.find(deviceId);
      if (entry && entry.waitsUntil === null) records.setOnline(entry, online);
    },

    lock() {
      keys.drop("phone");
      phones().forEach(records.end);
      door.closeIfUnused();
    },

    async resume() {
      sweep();
      if (phones().length === 0) return false;
      await door.open();
      return true;
    },

    dispose() {
      clearInterval(timer);
      records.flush();
    },
  };
}

function offerPhone(keys: Keys, address: PhoneAddress, sessionId: string, docId: string | null): Omit<PairingOffer, "expiresAt"> {
  // One offer at a time: the code shown last is the only one that works.
  keys.drop("phone");
  const key = keys.issue({ kind: "phone", name: DEFAULT_NAMES.phone, scope: phoneScope(sessionId, docId), life: OFFER_LIFE });
  const url = `https://${address.host}:${address.port}/#k=${key}&s=${sessionId}`;
  return { url, qr: drawQr(url), fingerprint: address.fingerprint };
}

const phoneNeedsConversation = (): GatewayError =>
  new GatewayError("bad_request", {
    en: "Start a conversation first.",
    fr: "Commencez d’abord une conversation.",
  });

const needsLink = (): GatewayError =>
  new GatewayError("not_allowed", {
    en: "Connect this device from Cocoon.",
    fr: "Connectez cet appareil à partir de Cocoon.",
  });

const windowStays = (): GatewayError =>
  new GatewayError("not_allowed", {
    en: "This is the Cocoon window. Quit Cocoon instead.",
    fr: "C’est la fenêtre de Cocoon. Quittez plutôt Cocoon.",
  });
