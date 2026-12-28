import type { ServerResponse } from "node:http";
import type { Device } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { UPLOAD_LIMIT } from "./body.js";
import { HttpError, badRequest } from "./errors.js";

/** Each file is held in memory until it is whole. */
const FILES_AT_ONCE = 3;
const WAITING = 16;
/** What one phone may add from one pairing to the next: ample for a day of work, and never the whole disk. */
export const PHONE_MOST = { bytes: 500 * 1024 * 1024, docs: 100, copies: 100 };

const wait = (): GatewayError =>
  new HttpError(
    "busy",
    { en: "Other files are still being added. Wait, then try again.", fr: "D’autres fichiers s’ajoutent encore. Attendez, puis réessayez." },
    429,
    { "Retry-After": "2" },
  );

const ENOUGH: Record<keyof typeof PHONE_MOST, () => GatewayError> = {
  bytes: () => new GatewayError("too_large", { en: "This phone has added many files. Add the next ones on the computer.", fr: "Ce téléphone a ajouté beaucoup de fichiers. Ajoutez les suivants sur l’ordinateur." }),
  docs: () => new GatewayError("not_allowed", { en: "This phone has made many documents. Make the next ones on the computer.", fr: "Ce téléphone a créé beaucoup de documents. Créez les suivants sur l’ordinateur." }),
  copies: () => new GatewayError("not_allowed", { en: "This phone has saved many copies. Save the next ones on the computer.", fr: "Ce téléphone a enregistré beaucoup de copies. Enregistrez les suivantes sur l’ordinateur." }),
};

/** What one device takes of the computer. The windows of the computer share one, limited only in files at once; each phone has its own. */
export class Portion {
  private coming = 0;
  private inFlight = 0;
  private readonly taken = { bytes: 0, docs: 0, copies: 0 };
  private busy = false;
  private readonly line: Array<() => void> = [];

  constructor(private readonly phone: boolean) {}

  private add(what: keyof typeof PHONE_MOST, amount: number): void {
    if (this.phone && this.taken[what] + amount > PHONE_MOST[what]) throw ENOUGH[what]();
    this.taken[what] += amount;
  }

  doc(): void {
    this.add("docs", 1);
  }

  copy(): void {
    this.add("copies", 1);
  }

  /** `size`: what the file says of itself, and the most that `read` takes. One that does not arrive is not counted. */
  async file<T>(size: number, read: () => Promise<T>): Promise<T> {
    if (this.coming >= FILES_AT_ONCE || (this.phone && this.coming > 0 && this.inFlight + size > UPLOAD_LIMIT)) throw wait();
    this.add("bytes", size);
    this.coming += 1;
    this.inFlight += size;
    try {
      return await read();
    } catch (error) {
      this.taken.bytes -= size;
      throw error;
    } finally {
      this.coming -= 1;
      this.inFlight -= size;
    }
  }

  /** What reads, makes or sends a whole file: one at a time for a phone, until its answer has left. The next ones wait. */
  async turn(res: ServerResponse): Promise<void> {
    if (!this.phone) return;
    if (this.busy) {
      if (this.line.length >= WAITING) throw wait();
      await new Promise<void>((go) => this.line.push(go));
    }
    this.busy = true;
    const next = (): void => {
      // The place goes straight to the next one.
      const go = this.line.shift();
      if (go) go();
      else this.busy = false;
    };
    if (res.closed) {
      next();
      throw badRequest();
    }
    res.once("close", next);
  }
}

export type Portions = (device: Device) => Portion;

export function createPortions(): Portions {
  const computer = new Portion(false);
  const phones = new Map<string, Portion>();
  return ({ id, kind }) => {
    if (kind !== "phone") return computer;
    const own = phones.get(id) ?? new Portion(true);
    phones.set(id, own);
    return own;
  };
}
