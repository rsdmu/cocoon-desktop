import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CanvasDoc, SessionDetail } from "@cocoon/shared";
import { actions, client, useChanges, useDoc, useMe, useSession } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useSay, useT } from "../../i18n/index.js";
import { Button, Dialog, Notice, Skeleton, State, toast, useNarrow } from "@cocoon/kit";
import { tell } from "../areas.js";
import { useWholeActs } from "../chat/acts.js";
import { answerCommands } from "../shell/commands.js";
import { stands, standsNoMore } from "./citations.js";
import { RailSlotContext, SLIDE_ZOOM_MAX, ZOOM_MAX, ZoomContext } from "./context.js";
import { WorkFind } from "./find/WorkFind.js";
import { Frame, ZoomPane } from "./Frame.js";
import { History } from "./History.js";
import { NewWork } from "./NewWork.js";
import { ReviewBar } from "./ReviewBar.js";
import { SaveDialog } from "./SaveDialog.js";
import { TopPanes } from "./TopPanes.js";
import { useSaving } from "./useSaving.js";
import { isForm, placeOf, waitingIn } from "./work.js";
import "./canvas.css";

/** Under this width the acts done less often go in « More ». */
const TIGHT = 780;

interface CanvasProps {
  sessionId: string;
  /** At the foot of the page, beside what Cocoon says: where its proposals are decided. */
  decisions: HTMLElement | null;
  /** The requests made before are shown. */
  earlier: boolean;
  onEarlier: () => void;
}

/** The document: its bar, and the editor of its kind under it. */
export function Canvas({ sessionId, ...foot }: CanvasProps) {
  const t = useT(canvasWords);
  const session = useSession(sessionId);
  const canEdit = useMe().scope.canEdit;
  const doc = useDoc(session?.activeDocId);
  const [failed, setFailed] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const activeId = session?.activeDocId ?? null;
  const missing = activeId !== null && doc === null;

  useEffect(() => {
    if (!missing || !activeId) return;
    let here = true;
    client().doc(activeId).catch(() => here && setFailed(activeId));
    return () => {
      here = false;
    };
  }, [missing, activeId, turn]);

  if (session && doc) return <Work key={sessionId} session={session} doc={doc} canEdit={canEdit} {...foot} />;
  return (
    <div className="cv-canvas">
      <div className="cv-centre">
        {session && !activeId ? (
          <NewWork sessionId={sessionId} canEdit={canEdit} />
        ) : failed && failed === activeId ? (
          <State
            kind="failed"
            title={t("loadFailed")}
            line={t("loadFailedLine")}
            acts={<Button onPress={() => { setFailed(null); setTurn((n) => n + 1); }}>{t("retry")}</Button>}
          />
        ) : (
          <Skeleton shape="page" label={t("loading")} className="cv-wait" />
        )}
      </div>
    </div>
  );
}

/** Printed in ink on white, whatever the theme of the screen. */
function usePrintInLight() {
  useEffect(() => {
    const root = document.documentElement;
    let dark = false;
    const before = () => {
      dark = root.classList.contains("dark");
      if (dark) root.classList.replace("dark", "light");
    };
    const after = () => {
      if (dark) root.classList.replace("light", "dark");
      dark = false;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
}

/** Narrower than this, the smallest text of a slide is under 8 pixels; at the other width it has 14. */
const SMALL_SLIDE = 640;
const READ_SLIDE = 1120;

function useTight() {
  const [tight, setTight] = useState(false);
  const ref = useCallback((bar: HTMLElement | null) => {
    if (!bar) return;
    const watch = new ResizeObserver(([entry]) => setTight(entry.contentRect.width < TIGHT));
    watch.observe(bar);
    return () => watch.disconnect();
  }, []);
  return { tight, ref };
}

/** Words typed elsewhere (the message, a dialog) keep their own undo. */
function typingElsewhere(canvas: HTMLElement | null): boolean {
  const at = document.activeElement;
  if (!(at instanceof HTMLElement) || !(at.isContentEditable || at.matches("input, textarea"))) return false;
  return !canvas?.contains(at) || at.matches(".cv-name-field, .cv-src-bar input");
}

/** Quitting now would lose work: it stays in sight, and goes by itself once the disk has it. */
function Unwritten() {
  const t = useT(canvasWords);
  return <Notice tone="danger" title={t("unwritten")} className="cv-unwritten" data-testid="cv-unwritten">{t("unwrittenLine")}</Notice>;
}

interface WorkProps extends Omit<CanvasProps, "sessionId"> { session: SessionDetail; doc: CanvasDoc; canEdit: boolean }

function Work({ session, doc, canEdit, decisions, earlier, onEarlier }: WorkProps) {
  const t = useT(canvasWords);
  const say = useSay();
  const narrow = useNarrow();
  const { tight, ref: bar } = useTight();
  const whole = useWholeActs(session.id, true);
  const sets = useChanges(doc.id);
  const saving = useSaving(doc);
  const [rail, setRail] = useState<HTMLElement | null>(null);
  // Each document keeps its own size: that of a slide says nothing of a letter.
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const zoom = sizes[doc.id] ?? 1;
  const setZoom = useCallback((size: number) => setSizes((all) => ({ ...all, [doc.id]: size })), [doc.id]);
  const [asked, setAsked] = useState<"new" | "close" | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const canvas = useRef<HTMLDivElement>(null);
  const work = useRef<HTMLDivElement>(null);
  const [zooming, setZooming] = useState(false);
  /** How many times the search was asked for since it was closed. */
  const [finding, setFinding] = useState(0);
  const find = useCallback(() => setFinding((n) => n + 1), []);
  const more = useRef<HTMLButtonElement>(null);
  const source = doc.content.kind === "source" && !isForm(doc.content);
  const readOnly = !canEdit || source;
  const waiting = !readOnly && waitingIn(sets).length > 0;

  useEffect(() => standsNoMore, []);
  usePrintInLight();
  useEffect(() => {
    setHistoryOpen(false);
    setZooming(false);
    setFinding(0);
  }, [doc.id]);

  const latestSets = useRef(sets);
  latestSets.current = sets;
  const onReady = useCallback((docId: string) => {
    const place = stands(docId);
    // A document that opens with changes waiting opens on the first one.
    const [first] = waitingIn(latestSets.current);
    if (place ?? first) tell("reveal", { docId, ...(place ?? placeOf(first.change.op)) });
  }, []);

  const { save, busy } = saving;
  useEffect(
    () =>
      answerCommands((command) => {
        if (command === "save") {
          if (!readOnly && !busy) save();
          return true;
        }
        // A source has its own search, over its pages.
        if (command === "search" && doc.content.kind !== "source") {
          find();
          return true;
        }
        if (command !== "undo" && command !== "redo") return false;
        if (typingElsewhere(canvas.current)) return false;
        if (!readOnly && (command === "undo" ? doc.canUndo : doc.canRedo)) void actions[command](doc.id).catch(() => undefined);
        return true;
      }),
    [readOnly, busy, save, find, doc.content.kind, doc.id, doc.canUndo, doc.canRedo],
  );

  const failedWith = (error: unknown) => toast({ text: error instanceof ClientError ? say(error.words) : t("loadFailed"), tone: "danger" });
  const choose = (id: string) => void client().patchSession(session.id, { activeDocId: id }).catch(failedWith);
  const openAgain = (path: string) => void client().openDoc(session.id, { path }).catch(failedWith);
  const reveal = (path: string) => void client().reveal(path).catch(failedWith);
  const closeNow = () => {
    setAsked(null);
    const name = doc.title || t("untitled");
    client().closeDoc(doc.id, session.id).then(() => toast({ text: t("closed", { name }) })).catch(failedWith);
  };
  const close = () => (!source && doc.revision !== doc.savedRevision ? setAsked("close") : closeNow());

  const tools = <div ref={setRail} className="cv-rail" />;
  const slides = doc.content.kind === "slides";
  const max = slides ? SLIDE_ZOOM_MAX : ZOOM_MAX;
  const zoomed = useMemo(() => ({ zoom, setZoom }), [zoom, setZoom]);
  const openZoom = () => {
    setZooming(true);
    // A slide too small to be read is made readable at once, not a tenth at a time.
    const wide = slides && zoom === 1 ? canvas.current?.querySelector(".cv-stage-slide")?.getBoundingClientRect().width ?? 0 : 0;
    if (wide > 0 && wide < SMALL_SLIDE) setZoom(Math.min(max, Math.round((2 * READ_SLIDE) / wide) / 2));
  };
  return (
    <div ref={canvas} className="cv-canvas" data-phone={narrow || undefined} data-tight={tight || undefined} data-review={waiting || undefined}>
      <RailSlotContext value={rail}>
        <ZoomContext value={zoomed}>
          <TopPanes
            barRef={bar}
            doc={doc}
            docs={session.docs}
            saving={saving}
            readOnly={readOnly}
            canEdit={canEdit}
            tight={tight}
            waiting={waiting}
            moreRef={more}
            tools={narrow ? null : tools}
            earlier={earlier}
            onEarlier={onEarlier}
            whole={whole.items}
            onHistory={() => setHistoryOpen(true)}
            onFind={find}
            onZoom={openZoom}
            onChoose={choose}
            onNew={() => setAsked("new")}
            onReveal={reveal}
            onClose={close}
          />
          {doc.unwritten && <Unwritten />}
          <div className="cv-room">
            <div ref={work} className="cv-work">
              <Frame doc={doc} sessionId={session.id} changeSets={sets} readOnly={readOnly} onReady={onReady} />
              {finding > 0 && doc.content.kind !== "source" && (
                <WorkFind
                  key={doc.id} doc={doc} root={work} readOnly={readOnly} waiting={waiting} asked={finding}
                  onClose={(entered) => { setFinding(0); if (!entered) more.current?.focus(); }}
                />
              )}
            </div>
            {(zoom !== 1 || (zooming && (!tight || slides))) && <ZoomPane max={max} onLeave={() => { setZooming(false); more.current?.focus(); }} />}
          </div>
          {narrow && tools}
          {!readOnly && <ReviewBar key={`review-${doc.id}`} doc={doc} sets={sets} place={decisions} />}
        </ZoomContext>
      </RailSlotContext>
      <History doc={doc} open={historyOpen} readOnly={readOnly} onClose={() => { setHistoryOpen(false); more.current?.focus(); }} />
      {whole.asked}
      <SaveDialog doc={doc} saving={saving} onOpenAgain={openAgain} />
      <Dialog open={asked === "new"} size="m" title={t("newTitle")} onClose={() => setAsked(null)}>
        <NewWork bare sessionId={session.id} canEdit={canEdit} onOpened={() => setAsked(null)} />
      </Dialog>
      <Dialog
        open={asked === "close"}
        size="s"
        title={t("closeAsk")}
        onClose={() => setAsked(null)}
        acts={
          <>
            <Button kind="danger" onPress={closeNow}>{t("closeAnyway")}</Button>
            <Button kind="solid" onPress={() => setAsked(null)}>{t("keepOpen")}</Button>
          </>
        }
      >
        <p>{t("closeAskLine", { name: doc.title || t("untitled") })}</p>
      </Dialog>
    </div>
  );
}
