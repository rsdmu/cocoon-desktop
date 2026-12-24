import qrcode from "qrcode-generator";
import { GatewayError } from "../ports.js";

/** The listener on the local network: open only while a phone is offered a place or has one. */

export interface PhoneAddress {
  host: string;
  port: number;
  fingerprint: string;
}

export interface PhoneListener {
  open(): Promise<PhoneAddress>;
  close(): Promise<void>;
}

export interface PhoneDoor {
  open(): Promise<PhoneAddress>;
  /** Opens, then runs `work` with the door held open. */
  during<T>(work: (address: PhoneAddress) => T): Promise<T>;
  closeIfUnused(): void;
}

export function createPhoneDoor(deps: {
  listener: PhoneListener;
  isReachable: (host: string) => boolean;
  isNeeded: () => boolean;
}): PhoneDoor {
  const { listener, isReachable } = deps;
  let address: PhoneAddress | null = null;
  let held = 0;
  let queue: Promise<unknown> = Promise.resolve();
  const needed = (): boolean => held > 0 || deps.isNeeded();

  /** One at a time: a close that crosses an open would leave the port in the wrong state. */
  function inOrder<T>(work: () => Promise<T>): Promise<T> {
    const result = queue.then(work);
    queue = result.catch(() => undefined);
    return result;
  }

  async function shut(): Promise<void> {
    address = null;
    await listener.close();
  }

  const door: PhoneDoor = {
    open: () =>
      inOrder(async () => {
        // The computer changed network: the old address would lead nowhere.
        if (address && !isReachable(address.host)) await shut();
        address ??= await listener.open();
        return address;
      }),
    async during(work) {
      held += 1;
      try {
        return work(await door.open());
      } catch (error) {
        throw error instanceof GatewayError ? error : cannotOpen();
      } finally {
        held -= 1;
        door.closeIfUnused();
      }
    },
    closeIfUnused() {
      if (needed()) return;
      // The tokens are already dead; a listener that fails to close opens nothing.
      inOrder(async () => {
        if (address && !needed()) await shut();
      }).catch(() => undefined);
    },
  };
  return door;
}

const cannotOpen = (): GatewayError =>
  new GatewayError("offline", {
    en: "Could not reach the phone. Connect this computer to Wi-Fi, then try again.",
    fr: "Téléphone injoignable. Connectez cet ordinateur au Wi-Fi, puis réessayez.",
  });

/** Row by row, true is a dark cell. */
export function drawQr(text: string): boolean[][] {
  const code = qrcode(0, "M");
  code.addData(text, "Byte");
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, col) => code.isDark(row, col)));
}
