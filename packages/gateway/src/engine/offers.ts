import type { Bus, SessionsPort } from "../ports.js";
import type { Run } from "./run.js";

interface Offer {
  answer: string;
  docId: string;
}

/**
 * « Change the document », on the last answer of a conversation when it was given in doubt. The offer ends
 * with the next message, with the document, and once it was taken.
 */
export function createOffers({ sessions, bus }: { sessions: SessionsPort; bus: Bus }) {
  const offers = new Map<string, Offer>();

  function withdraw(sessionId: string): void {
    const offered = offers.get(sessionId);
    if (!offered) return;
    offers.delete(sessionId);
    const { mayChange: _gone, ...message } = sessions.getMessage(offered.answer);
    sessions.putMessage(message);
  }

  bus.on((event) => {
    if (event.type === "doc_closed" && offers.get(event.sessionId)?.docId === event.docId) withdraw(event.sessionId);
  });

  return {
    /** The document that the request behind this answer may change; null when it is not offered any more. */
    docOf: (sessionId: string, answer: string): string | null => {
      const offered = offers.get(sessionId);
      return offered?.answer === answer ? offered.docId : null;
    },
    /** Before the answer ends, so that its last words and the offer arrive together. */
    make({ live: { message }, doc, mayChange, session }: Run): void {
      if (!mayChange || !doc) return;
      const { docs, messages } = sessions.get(session.id);
      if (messages.at(-1)?.id !== message.id || !docs.some((one) => one.id === doc.id)) return;
      message.mayChange = true;
      offers.set(session.id, { answer: message.id, docId: doc.id });
    },
    withdraw,
  };
}
