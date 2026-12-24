import type { GatewayEvent } from "@cocoon/shared";
import { changeMessage } from "./reduce.js";
import { getState, update } from "./state.js";

type Delta = Extract<GatewayEvent, { type: "delta" }>;

/** `requestAnimationFrame` sleeps in a hidden page; words must still arrive there. */
function nextFrame(act: () => void): () => void {
  if (document.visibilityState === "hidden" || typeof requestAnimationFrame !== "function") {
    const timer = setTimeout(act, 100);
    return () => clearTimeout(timer);
  }
  const frame = requestAnimationFrame(act);
  // A page hidden before the frame comes would keep its words until it is shown again.
  const timer = setTimeout(() => { cancelAnimationFrame(frame); act(); }, 200);
  return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
}

/** Words as they come: gathered, then written once a frame. A hole in them reads the conversation again. */
export function createWords(onHole: (sessionId: string) => void) {
  const waiting = new Map<string, { sessionId: string; text: string }>();
  const holes = new Set<string>();
  let cancel: (() => void) | null = null;

  const flush = (): void => {
    cancel?.();
    cancel = null;
    if (!waiting.size) return;
    const batch = [...waiting];
    waiting.clear();
    update((state) => batch.reduce(
      (held, [messageId, { sessionId, text }]) => changeMessage(held, sessionId, messageId, (m) => ({ ...m, text: m.text + text })),
      state,
    ));
  };

  return {
    flush,
    add({ sessionId, messageId, offset, text }: Delta): void {
      const message = getState().details[sessionId]?.messages.find((m) => m.id === messageId);
      if (message && message.status !== "streaming") return;
      const held = waiting.get(messageId);
      const length = (message?.text.length ?? 0) + (held?.text.length ?? 0);
      if (!message || offset > length) {
        if (!getState().details[sessionId] || holes.has(sessionId)) return;
        holes.add(sessionId);
        // A moment, so that a run of lost words makes one reading.
        setTimeout(() => { holes.delete(sessionId); onHole(sessionId); }, 50);
        return;
      }
      const fresh = text.slice(length - offset);
      if (!fresh) return;
      waiting.set(messageId, { sessionId, text: (held?.text ?? "") + fresh });
      cancel ??= nextFrame(flush);
    },
    /** The whole message has come: words that waited are already in it. */
    forget: (messageId: string): void => void waiting.delete(messageId),
    close(): void {
      cancel?.();
      waiting.clear();
    },
  };
}

export type WordsInbox = ReturnType<typeof createWords>;
