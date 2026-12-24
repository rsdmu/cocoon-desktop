import type { ClientKind, DeviceScope } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { matches, newSecret, sha256 } from "./secrets.js";

/** One-time keys, put after the `#` of an address: for the window, a browser, or a phone's QR. */

const MAX_KEYS = 32;

interface KeyInput {
  kind: ClientKind;
  name: string;
  scope: DeviceScope;
  life: number;
}

interface OneTimeKey extends Omit<KeyInput, "life"> {
  hash: Buffer;
  expiresAt: number;
}

export interface Keys {
  issue(input: KeyInput): string;
  /** Gives what the key stands for, once. */
  take(key: string): OneTimeKey;
  has(kind: ClientKind): boolean;
  drop(kind: ClientKind): void;
  /** True when a key ended. */
  sweep(): boolean;
}

export function createKeys(now: () => number): Keys {
  let keys: OneTimeKey[] = [];
  return {
    issue({ life, ...input }) {
      const key = newSecret();
      keys = [...keys.slice(1 - MAX_KEYS), { ...input, hash: sha256(key), expiresAt: now() + life }];
      return key;
    },
    take(key) {
      const [found] = keys.filter((kept) => matches(kept.hash, key));
      if (!found) {
        throw new GatewayError("not_signed_in", {
          en: "This link has expired. Open Cocoon again.",
          fr: "Ce lien a expiré. Rouvrez Cocoon.",
        });
      }
      keys = keys.filter((kept) => kept !== found);
      return found;
    },
    has: (kind) => keys.some((key) => key.kind === kind),
    drop(kind) {
      keys = keys.filter((key) => key.kind !== kind);
    },
    sweep() {
      const before = keys.length;
      keys = keys.filter((key) => key.expiresAt > now());
      return keys.length < before;
    },
  };
}
