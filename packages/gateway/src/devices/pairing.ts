import type { PairingOffer } from "@cocoon/shared";
import type { Keys } from "./keys.js";
import { drawQr, type PhoneAddress, type PhoneDoor } from "./phoneDoor.js";
import { phoneScope } from "./scopes.js";
import { MINUTE } from "./secrets.js";

/** The code that a screen shows to a phone. One at a time: the one shown last is the only one that works. */

const OFFER_LIFE = 5 * MINUTE;

export interface Pairing {
  offer(sessionId: string, docId: string | null): Promise<PairingOffer>;
  /** The code opens nothing any more. Phones that used one before are not touched. */
  end(): void;
}

export function createPairing(deps: { keys: Keys; door: PhoneDoor; now: () => number; name: string }): Pairing {
  const { keys, door, now, name } = deps;
  let timesEnded = 0;

  function draw({ host, port, fingerprint }: PhoneAddress, sessionId: string, docId: string | null): PairingOffer {
    keys.drop("phone");
    const key = keys.issue({ kind: "phone", name, scope: phoneScope(sessionId, docId), life: OFFER_LIFE });
    const url = `https://${host}:${port}/#k=${key}&s=${sessionId}`;
    return { url, qr: drawQr(url), fingerprint, expiresAt: new Date(now() + OFFER_LIFE).toISOString() };
  }

  return {
    async offer(sessionId, docId) {
      const before = timesEnded;
      return door.during((address) => {
        const offer = draw(address, sessionId, docId);
        // Ended while the listener was opening: nobody sees this code.
        if (timesEnded !== before) keys.drop("phone");
        return offer;
      });
    },
    end() {
      timesEnded += 1;
      keys.drop("phone");
      door.closeIfUnused();
    },
  };
}
