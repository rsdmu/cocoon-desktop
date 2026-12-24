import { newId, type Approval } from "@cocoon/shared";
import { GatewayError, type ApprovalsPort, type Bus, type SessionsPort } from "./ports.js";

const APPROVAL_MINUTES = 10;

interface Waiting {
  approval: Approval;
  timer: NodeJS.Timeout;
  resolve: (approval: Approval) => void;
}

const settled = (): GatewayError =>
  new GatewayError("bad_request", {
    en: "This request is closed. Ask again.",
    fr: "Cette demande est close. Refaites-la.",
  });

/**
 * Nothing leaves the computer without a yes, and a yes serves once. Requests live in memory only:
 * after a restart none can be approved (the sessions mark the old ones as expired).
 */
export function createApprovals({
  sessions,
  bus,
}: {
  sessions: SessionsPort;
  bus: Bus;
}): ApprovalsPort & { get(id: string): Approval | null; dispose(): void } {
  const waiting = new Map<string, Waiting>();
  const known = new Map<string, Approval>();

  // The conversation keeps the record and emits the `approval` event.
  const keep = (approval: Approval): Approval => {
    known.set(approval.id, approval);
    sessions.putApproval(approval);
    return structuredClone(approval);
  };

  const close = (entry: Waiting, status: "approved" | "denied" | "expired", resultText?: string): Approval => {
    clearTimeout(entry.timer);
    waiting.delete(entry.approval.id);
    const next: Approval = { ...entry.approval, status, ...(resultText ? { resultText } : {}) };
    try {
      return keep(next);
    } finally {
      // Whoever waits is always answered, even when the record could not be kept.
      entry.resolve(structuredClone(next));
    }
  };

  const expireWhere = (test: (approval: Approval) => boolean): void => {
    for (const entry of [...waiting.values()]) if (test(entry.approval)) close(entry, "expired");
  };

  // A stopped answer or a deleted conversation no longer needs its yes.
  const off = bus.on((event) => {
    if (event.type === "session_deleted") {
      expireWhere((approval) => approval.sessionId === event.sessionId);
      for (const approval of [...known.values()]) if (approval.sessionId === event.sessionId) known.delete(approval.id);
    } else if (event.type === "message" && (event.message.status === "stopped" || event.message.status === "failed")) {
      expireWhere((approval) => approval.messageId === event.message.id);
    }
  });

  return {
    ask(input) {
      const now = Date.now();
      const life = APPROVAL_MINUTES * 60_000;
      const approval: Approval = {
        ...structuredClone(input),
        id: newId("a"),
        status: "pending",
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + life).toISOString(),
      };
      const kept = keep(approval);
      const decided = new Promise<Approval>((resolve) => {
        const timer = setTimeout(() => {
          const entry = waiting.get(approval.id);
          if (entry) close(entry, "expired");
        }, life);
        timer.unref?.();
        waiting.set(approval.id, { approval, timer, resolve });
      });
      return { approval: kept, decided };
    },

    decide(id, approved, reason) {
      if (typeof approved !== "boolean") {
        throw new GatewayError("bad_request", { en: "Answer yes or no.", fr: "Répondez par oui ou non." });
      }
      const entry = waiting.get(id);
      if (!entry) throw settled();
      // The timer sleeps with the computer; the clock does not.
      if (Date.now() >= Date.parse(entry.approval.expiresAt)) {
        close(entry, "expired");
        throw settled();
      }
      const why = !approved && typeof reason === "string" ? reason.trim().slice(0, 500) : "";
      return close(entry, approved ? "approved" : "denied", why);
    },

    finish(id, ok, resultText) {
      const approval = known.get(id);
      if (approval?.status !== "approved") throw settled();
      return keep({
        ...approval,
        status: ok ? "done" : "failed",
        ...(resultText ? { resultText: resultText.slice(0, 4000) } : {}),
      });
    },

    get(id) {
      const approval = known.get(id);
      return approval ? structuredClone(approval) : null;
    },

    dispose() {
      off();
      expireWhere(() => true);
    },
  };
}
