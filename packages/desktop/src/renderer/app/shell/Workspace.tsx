import { useCallback, useEffect, useState } from "react";
import { client, useMe, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Button, State } from "@cocoon/kit";
import { go, type Route } from "../areas.js";
import { useCitations } from "../canvas/citations.js";
import { area } from "./Boundary.js";
import { DropZone } from "./DropZone.js";
import { PageBar } from "./PageBar.js";
import { usePage } from "./usePage.js";
import "./Workspace.css";

const Canvas = area(async () => (await import("../canvas/Canvas.js")).Canvas);
const Chat = area(async () => (await import("../chat/Chat.js")).Chat);

/** Reads the conversation, and says when it cannot be opened. */
function useOpening(sessionId: string) {
  const known = useStore((state) => !!state.details[sessionId]);
  const [failed, setFailed] = useState(false);
  const read = useCallback(() => {
    setFailed(false);
    // Not `actions.openSession`: this place says the failure itself, a toast would say it twice.
    client().session(sessionId).catch(() => setFailed(true));
  }, [sessionId]);
  useEffect(read, [read]);
  return { known, failed: failed && !known, read };
}

function NotOpen({ failed, onAgain }: { failed: boolean; onAgain: () => void }) {
  const t = useT(shellWords);
  // A paired phone has one page and no home.
  const home = useMe().kind !== "phone";
  if (!failed) {
    return <main className="sh-centre sh-late" id="main" tabIndex={-1}><State kind="wait" title={t("opening")} /></main>;
  }
  const acts = (
    <>
      {home && <Button onPress={() => go({ page: "home" })}>{t("goHome")}</Button>}
      <Button onPress={onAgain}>{t("again")}</Button>
    </>
  );
  return (
    <main className="sh-centre" id="main" tabIndex={-1}>
      <State kind="failed" title={t("goneTitle")} line={t("goneLine")} acts={acts} />
    </main>
  );
}

/** The one document a phone was given is closed on the computer: nothing it could ask here would be allowed. */
function Closed() {
  const t = useT(shellWords);
  return (
    <main className="sh-centre" id="main" tabIndex={-1}>
      <State kind="empty" scene="none" title={t("closedTitle")} line={t("refusedLine")} />
    </main>
  );
}

export function Workspace({ sessionId, route }: { sessionId: string; route: Route }) {
  const { known, failed, read } = useOpening(sessionId);
  const { kind, scope } = useMe();
  const closed = useStore(({ details: { [sessionId]: session } }) => scope.docId !== null && !!session && !session.docs.some((doc) => doc.id === scope.docId));
  if (closed) return <Closed />;
  if (known) return <Page sessionId={sessionId} />;
  return (
    <div className="sh-page">
      {kind !== "phone" && <PageBar route={route} />}
      <NotOpen failed={failed} onAgain={read} />
    </div>
  );
}

/** One tree with a document or without: the request is never made again, so no draft and no place is lost. */
function Page({ sessionId }: { sessionId: string }) {
  const t = useT(shellWords);
  // One plain fact and not the session: its words change many times a second.
  const hasWork = useStore(({ details: { [sessionId]: session } }) => !!session && (session.activeDocId !== null || session.docs.length > 0));
  const { earlier, setEarlier, foot, page } = usePage(hasWork);
  useCitations(sessionId);
  const [decisions, setDecisions] = useState<HTMLElement | null>(null);
  return (
    <div className="sh-work" data-mode={hasWork ? "document" : "alone"}>
      {hasWork && (
        <main ref={page} className="sh-canvas" id="main" tabIndex={-1} aria-label={t("document")}>
          <Canvas sessionId={sessionId} decisions={decisions} earlier={earlier} onEarlier={() => setEarlier(!earlier)} />
        </main>
      )}
      <section key="chat" ref={foot} className="sh-chat" id={hasWork ? undefined : "main"} aria-label={t("requests")} tabIndex={-1}>
        <Chat sessionId={sessionId} place={hasWork ? "foot" : "alone"} earlier={earlier} decisions={setDecisions} />
      </section>
      <DropZone sessionId={sessionId} />
    </div>
  );
}
