import type { DocSummary, SessionDetail, SessionSummary } from "@cocoon/shared";
import type { Bus } from "../ports.js";
import { fold, isRunning, type Stored } from "./record.js";

/** What the screens see of a conversation. */
export interface SessionView {
  summary(data: Stored): SessionSummary;
  detail(data: Stored): SessionDetail;
  /** Emits `session` and gives what it said. */
  tell(data: Stored): SessionSummary;
  /** Every word of the query is in the title, in a message or in the name of a document, accents and capitals aside. */
  search(items: Stored[], query: string | undefined): Stored[];
}

export function createView({
  bus,
  docSummary,
}: {
  bus: Bus;
  docSummary: (id: string) => DocSummary | null;
}): SessionView {
  const docsOf = (data: Stored): DocSummary[] => data.docIds.map((id) => docSummary(id)).filter((doc) => doc !== null);

  const summary = (data: Stored): SessionSummary => {
    const docs = docsOf(data);
    return {
      id: data.id,
      title: data.title,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      origin: data.origin,
      pinned: data.pinned,
      ...(data.memory === false ? { memory: false as const } : {}),
      running: isRunning(data),
      activeDocId: docs.some((doc) => doc.id === data.activeDocId) ? data.activeDocId : null,
      docs,
    };
  };

  const detail = (data: Stored): SessionDetail => ({
    ...summary(data),
    messages: structuredClone(data.messages),
    changeSets: structuredClone(data.changeSets),
    approvals: structuredClone(data.approvals),
  });

  const tell = (data: Stored): SessionSummary => {
    const session = summary(data);
    bus.emit({ type: "session", session });
    return session;
  };

  const matches = (data: Stored, terms: string[]): boolean => {
    const words = fold([data.title, ...data.messages.map((message) => message.text), ...docsOf(data).map((doc) => doc.title)].join("\n"));
    return terms.every((term) => words.includes(term));
  };

  return {
    summary,
    detail,
    tell,
    search(items, query) {
      const terms = typeof query === "string" ? fold(query.slice(0, 500)).split(" ").filter(Boolean) : [];
      return terms.length === 0 ? items : items.filter((data) => matches(data, terms));
    },
  };
}
