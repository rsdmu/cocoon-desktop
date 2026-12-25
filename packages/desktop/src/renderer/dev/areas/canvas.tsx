import { useEffect, useState } from "react";
import { Canvas } from "../../app/canvas/Canvas.js";
import { NewWork } from "../../app/canvas/NewWork.js";
import { actions, useStore } from "../../client/store.js";
import { Segment, Toasts } from "@cocoon/kit";

/** The canvas alone. `&state=new`: no work yet. `&session=<id>`; else the choice at the foot. */
export default function CanvasArea() {
  const query = new URLSearchParams(location.search);
  const sessions = useStore((s) => s.app?.sessions);
  const withWork = (sessions ?? []).filter((one) => one.activeDocId);
  const [chosen, setChosen] = useState(query.get("session"));
  const [decisions, setDecisions] = useState<HTMLElement | null>(null);
  const id = chosen ?? withWork[0]?.id ?? sessions?.[0]?.id;
  useEffect(() => {
    if (id) void actions.openSession(id).catch(() => undefined);
  }, [id]);
  if (!id) return null;
  if (query.get("state") === "new") return <><NewWork sessionId={id} canEdit /><Toasts /></>;
  return (
    <div style={{ height: "100%", position: "relative" }}>
      <Canvas sessionId={id} decisions={decisions} earlier={false} onEarlier={() => undefined} />
      <div ref={setDecisions} style={{ position: "absolute", right: 20, bottom: 12 }} />
      {query.has("pick") && (
        <div style={{ position: "fixed", right: 12, bottom: 12 }}>
          <Segment label="Document" value={id} onChange={setChosen} items={withWork.map((one) => ({ id: one.id, label: one.title }))} />
        </div>
      )}
      <Toasts />
    </div>
  );
}
