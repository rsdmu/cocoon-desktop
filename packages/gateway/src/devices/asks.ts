import type { AskState, Device } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { isId, matches, MINUTE, newSecret, requestEnded, sha256 } from "./secrets.js";

/** Requests of a pane that has no key: it polls with a secret until the person answers. */

const MAX_WAITING = 3;
/** After the answer, the time a pane has to read it. A pane in the background polls slowly. */
const ANSWER_LIFE = 2 * MINUTE;

interface Ask {
  secretHash: Buffer;
  outcome: AskState["status"];
  token: string | null;
  read: boolean;
  /** Set with the answer. Until then the device's own wait is the limit. */
  endsAt: number;
}

export interface Asks {
  /** Throws `busy` when too many wait. */
  checkRoom(): void;
  /** Gives the secret to poll with. */
  open(id: string): string;
  accept(id: string, giveToken: () => string): void;
  refuse(id: string): void;
  state(id: string, secret: string, device: () => Device | null): AskState;
  /** Forgets old answers. Gives the devices that were accepted but never came for their token. */
  sweep(): string[];
}

export function createAsks(now: () => number): Asks {
  const asks = new Map<string, Ask>();

  function answer(id: string, outcome: "accepted" | "refused", giveToken?: () => string): void {
    const ask = asks.get(id);
    if (ask) Object.assign(ask, { outcome, token: giveToken?.() ?? null, endsAt: now() + ANSWER_LIFE });
  }

  return {
    checkRoom() {
      if ([...asks.values()].filter((ask) => ask.outcome === "waiting").length < MAX_WAITING) return;
      throw new GatewayError("busy", {
        en: "Other requests are waiting. Answer them in Cocoon, then try again.",
        fr: "D’autres demandes attendent. Répondez-y dans Cocoon, puis réessayez.",
      });
    },
    open(id) {
      const secret = newSecret();
      asks.set(id, { secretHash: sha256(secret), outcome: "waiting", token: null, read: false, endsAt: Infinity });
      return secret;
    },
    accept: (id, giveToken) => answer(id, "accepted", giveToken),
    refuse: (id) => answer(id, "refused"),
    state(id, secret, device) {
      const ask = isId(id) ? asks.get(id) : undefined;
      // Same answer for a wrong secret and an unknown id: neither tells which ids exist.
      if (!ask || !matches(ask.secretHash, secret)) throw requestEnded();
      const accepted = ask.outcome === "accepted" ? device() : null;
      if (accepted && ask.token) {
        ask.read = true;
        return { status: "accepted", token: ask.token, device: accepted };
      }
      return { status: ask.outcome === "waiting" ? "waiting" : "refused" };
    },
    sweep() {
      const ended = [...asks].filter(([, ask]) => ask.endsAt <= now());
      for (const [id] of ended) asks.delete(id);
      return ended.filter(([, ask]) => ask.outcome === "accepted" && !ask.read).map(([id]) => id);
    },
  };
}
