import type { DocSummary, SessionSummary } from "@cocoon/shared";

/** The document in front, else the last one opened. */
export function workOf(session: SessionSummary): DocSummary | null {
  return session.docs.find((doc) => doc.id === session.activeDocId) ?? session.docs.at(-1) ?? null;
}

/** What the gateway calls one that was given no name: it tells nothing, the name of its document does. */
const UNNAMED = new Set(["", "New conversation", "Nouvelle conversation"]);

export function nameOf(session: SessionSummary, untitled: string): string {
  const title = session.title.trim();
  return (UNNAMED.has(title) ? workOf(session)?.title : title) || untitled;
}
