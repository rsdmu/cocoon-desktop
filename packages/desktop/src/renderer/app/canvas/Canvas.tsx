import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readSourceRef, type CanvasDoc, type Citation, type SessionDetail } from "@cocoon/shared";
import { actions, client, useChanges, useDoc, useMe, useSession, useStore } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useSay, useT } from "../../i18n/index.js";
import { Button, Dialog, Skeleton, State, toast, useNarrow } from "@cocoon/kit";
import { hear, tell } from "../areas.js";
import { useWholeActs } from "../chat/acts.js";
import { answerCommands } from "../shell/commands.js";
import { RailSlotContext, SLIDE_ZOOM_MAX, ZOOM_MAX, ZoomContext } from "./context.js";
import { Frame, ZoomPane } from "./Frame.js";
import { History } from "./History.js";
import { NewWork } from "./NewWork.js";
import { ReviewBar } from "./ReviewBar.js";
import { SaveDialog } from "./SaveDialog.js";
import { TopPanes } from "./TopPanes.js";
import { useSaving } from "./useSaving.js";
import { placeOf, placeOfCitation, waitingIn, type Place } from "./work.js";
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

/** Opens what an answer quotes, and goes there once its editor stands. */
function useCitations(session: SessionDetail, onReady: { current: Map<string, Place> }, readyId: { current: string | null }) {
  const t = useT(canvasWords);
  const say = useSay();
  const known = useStore((s) => s.docs);
  const me = useMe();
  const latest = useRef({ session, known, me });
  latest.current = { session, known, me };
  const turn = useRef(0);

  const open = useCallback(
    async (citation: Citation) => {
      const mine = ++turn.current;
      const { session: now, known: docs, me: who } = latest.current;
      const source = readSourceRef(citation.sourcePath);
      // A mail or a page of a connection has no place here: its words are the source.
      if (source.kind === "item") return toast({ text: `« ${citation.excerpt} »` });
      const held = now.docs.find((one) =>
        source.kind === "file" ? one.sourcePath === source.path || docs[one.id]?.savedPath === source.path : one.id === source.id,
      );
      // A document closed since has no way back: its words are shown instead.
      // Nor has a file of the computer, seen from a phone.
      const away = who.kind === "phone" && (source.kind === "file" || who.scope.docId !== null);
      if (!held && (source.kind === "doc" || away)) return toast({ text: `« ${citation.excerpt} »` });
      try {
        const from = source.kind === "file" ? { path: source.path } : { uploadId: source.id };
        const doc = held ? (docs[held.id] ?? (await client().doc(held.id))) : await client().openDoc(now.id, from);
        // Another source was pressed meanwhile: the last one wins.
        if (mine !== turn.current) return;
        const place = placeOfCitation(citation, doc);
        if (readyId.current === doc.id) return tell("reveal", { docId: doc.id, ...place });
        onReady.current.set(doc.id, place);
        if (latest.current.session.activeDocId !== doc.id) await client().patchSession(now.id, { activeDocId: doc.id });
      } catch (error) {
        toast({ text: error instanceof ClientError ? say(error.words) : t("sourceFailed"), tone: "danger" });
      }
    },
    [onReady, readyId, say, t],
  );
  useEffect(
    () => hear("citation", ({ sessionId, citation }) => {
      if (sessionId === session.id) void open(citation);
    }),
    [open, session.id],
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
  return !canvas?.contains(at) || at.matches(".cv-name-field");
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
  const [zooming, setZooming] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  const places = useRef(new Map<string, Place>());
  const readyId = useRef<string | null>(null);
  const source = doc.content.kind === "source";
  const readOnly = !canEdit || source;
  const waiting = !readOnly && waitingIn(sets).length > 0;

  useCitations(session, places, readyId);
  usePrintInLight();
  useEffect(() => {
    setHistoryOpen(false);
    setZooming(false);
  }, [doc.id]);

  const latestSets = useRef(sets);
  latestSets.current = sets;
  const onReady = useCallback((docId: string) => {
    readyId.current = docId;
    const place = places.current.get(docId);
    places.current.delete(docId);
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
        if (command !== "undo" && command !== "redo") return false;
        if (typingElsewhere(canvas.current)) return false;
        if (!readOnly && (command === "undo" ? doc.canUndo : doc.canRedo)) void actions[command](doc.id).catch(() => undefined);
        return true;
      }),
    [readOnly, busy, save, doc.id, doc.canUndo, doc.canRedo],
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
            onZoom={openZoom}
            onChoose={choose}
            onNew={() => setAsked("new")}
            onReveal={reveal}
            onClose={close}
          />
          <div className="cv-room">
            <div className="cv-work">
              <Frame doc={doc} sessionId={session.id} changeSets={sets} readOnly={readOnly} onReady={onReady} />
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
