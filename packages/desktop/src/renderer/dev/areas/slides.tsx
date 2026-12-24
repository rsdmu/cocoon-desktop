import { useEffect, useState } from "react";
import type { ChangeSet, DocOp, Slide } from "@cocoon/shared";
import { SlidesEditor } from "../../app/canvas/slides/SlidesEditor.js";
import { RailSlotContext } from "../../app/canvas/context.js";
import { client, useDoc } from "../../client/store.js";
import { Toasts } from "@cocoon/kit";

const query = new URLSearchParams(location.search);
const ID = "d_briefing";

/** The slides alone. `&state=proposals` · `full` (too many words) · `read` · `empty`; `&slide=<n>` opens one. */
export default function SlidesArea() {
  const doc = useDoc(ID);
  const [rail, setRail] = useState<HTMLElement | null>(null);
  const state = query.get("state");
  useEffect(() => void client().doc(ID).catch(() => undefined), []);
  if (doc?.content.kind !== "slides") return null;
  const all = doc.content.slides;
  const first = Number(query.get("slide") ?? 1) - 1;
  const full = (slide: Slide): Slide => ({ ...slide, bullets: Array.from({ length: 14 }, (_, i) => `${slide.bullets[i % slide.bullets.length]} (${i + 1})`) });
  const slides = state === "empty" ? [] : state === "full" ? [full(all[1]), ...all.slice(2)] : [...all.slice(first), ...all.slice(0, first)];
  return (
    <RailSlotContext.Provider value={rail}>
      <div style={{ position: "fixed", inset: 0, background: "var(--ct-canvas)" }}>
        <SlidesEditor doc={{ ...doc, content: { kind: "slides", slides } }} sessionId="s_briefing" changeSets={state === "proposals" ? [proposals(all)] : []} readOnly={state === "read"} />
        <div ref={setRail} style={{ position: "fixed", bottom: 8, right: 8 }} />
      </div>
      <Toasts />
    </RailSlotContext.Provider>
  );
}

function proposals(slides: Slide[]): ChangeSet {
  const ops: DocOp[] = [
    { op: "replace_slide", slideId: slides[0].id, slide: { ...slides[0], title: `${slides[0].title} 2026`, author: "cocoon" } },
    { op: "insert_slide", afterId: slides[1].id, slide: { ...slides[1], id: "sl_new", title: `${slides[1].title} +`, author: "cocoon" } },
    { op: "delete_slide", slideId: slides[2].id },
    { op: "move_slide", slideId: slides[4].id, afterId: slides[0].id },
  ];
  return { id: "cs_dev", docId: ID, sessionId: "s_briefing", messageId: "m_brief_2", baseRevision: 7, summary: "", createdAt: "", changes: ops.map((op, i) => ({ id: `c${i}`, op, before: "", after: "", reason: i ? undefined : slides[0].bullets[0], status: "pending" })) };
}
