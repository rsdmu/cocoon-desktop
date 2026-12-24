import { useEffect, useRef, useState } from "react";
import type { StoreState } from "../../client/store.js";
import { useStore } from "../../client/store.js";

export type Side = "chat" | "canvas";

/** Only the end of an answer counts: its words as they come would never let the mark rest. */
function chatNow(state: StoreState, sessionId: string): string {
  const session = state.details[sessionId];
  const last = session?.messages.at(-1);
  return last ? `${last.id}:${last.status}:${session.approvals.filter((a) => a.status === "pending").length}` : "";
}

function canvasNow(state: StoreState, sessionId: string): string {
  const doc = state.docs[state.details[sessionId]?.activeDocId ?? ""];
  if (!doc) return "";
  const waiting = (state.changeSets[doc.id] ?? []).flatMap((set) => set.changes).filter((c) => c.status === "pending");
  return `${doc.id}:${doc.revision}:${waiting.length}`;
}

/** On a phone one side hides the other: did the hidden one move since it was last seen? */
export function useHiddenChange(sessionId: string, side: Side): Side | null {
  const chat = useStore((state) => chatNow(state, sessionId));
  const canvas = useStore((state) => canvasNow(state, sessionId));

  const seen = useRef({ chat, canvas });
  const [moved, setMoved] = useState<Side | null>(null);

  useEffect(() => {
    const hidden: Side = side === "chat" ? "canvas" : "chat";
    const now = { chat, canvas };
    // What just loaded is not a change.
    const news = seen.current[hidden] !== "" && now[hidden] !== seen.current[hidden];
    seen.current = { ...now, [hidden]: seen.current[hidden] || now[hidden] };
    setMoved(news ? hidden : null);
  }, [side, chat, canvas]);

  return moved;
}
