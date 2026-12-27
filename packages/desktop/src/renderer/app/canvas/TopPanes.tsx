import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref, type RefObject } from "react";
import type { CanvasDoc, DocSummary } from "@cocoon/shared";
import { actions, useConnectors, useMe, useSettings } from "../../client/store.js";
import { canvasWords } from "../../i18n/canvas.js";
import { findWords } from "../../i18n/find.js";
import { useSay, useT } from "../../i18n/index.js";
import { Button, IconButton, Popover, type MenuItem, isComposing } from "@cocoon/kit";
import { go } from "../areas.js";
import { DocTabs } from "./DocTabs.js";
import { senderOf } from "./email/address.js";
import { ExportMenu } from "./ExportMenu.js";
import type { Saving } from "./useSaving.js";
import { fileNameOf, isForm, originalFormat } from "./work.js";
import "./TopPanes.css";

interface NameProps { doc: CanvasDoc; readOnly: boolean; /** A save lasts. */ saving: boolean }

/** Most saves are too short to be told: true once one lasts. */
function useSlow(busy: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), 1000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [busy]);
  return slow;
}

/** The name is pressed to be changed, in its own place. Enter keeps it, Escape gives the old one back. */
function Name({ doc, readOnly, saving }: NameProps) {
  const t = useT(canvasWords);
  const [draft, setDraft] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  const name = doc.title || t("untitled");
  const path = doc.savedPath ?? doc.sourcePath;
  const file = path ? fileNameOf(path) : "";
  // What is only read is no draft of anyone.
  const unsaved = () => (doc.content.kind === "source" && !isForm(doc.content) ? "" : t(doc.origin === "word" ? "where_word" : "where_draft"));
  // The name of the file only when it is not the name of the work said twice.
  const where = path ? (file.replace(/\.[^.]+$/, "") === doc.title ? "" : file) : unsaved();
  const second = saving ? t("saving") : [where, readOnly && doc.content.kind !== "source" ? t("viewOnly") : ""].filter(Boolean).join(" · ");

  useEffect(() => {
    if (draft === null && back.current) {
      back.current = false;
      button.current?.focus();
    }
  }, [draft]);

  const keep = () => {
    if (draft === null) return;
    const title = draft.trim();
    setDraft(null);
    if (title && title !== doc.title) void actions.edit(doc.id, [{ op: "set_title", title }]).catch(() => undefined);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (isComposing(event.nativeEvent)) return;
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    back.current = true;
    if (event.key === "Enter") keep();
    else setDraft(null);
  };

  if (draft !== null) {
    return (
      <input
        className="cv-name-field"
        aria-label={t("nameField")}
        value={draft}
        maxLength={200}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={keep}
        onKeyDown={onKeyDown}
      />
    );
  }
  const lines = (
    <>
      <span className="cv-name-first">{name}</span>
      {second && <span className="cv-name-second">{second}</span>}
    </>
  );
  if (readOnly) return <div className="cv-name" title={path ?? name}>{lines}</div>;
  return (
    <button ref={button} type="button" className="cv-name" title={path ?? name} aria-label={[t("rename", { name }), second].filter(Boolean).join(". ")} onClick={() => setDraft(doc.title)}>
      {lines}
    </button>
  );
}

/** « Save » is there while something is in no file, and goes with a last word. The focus goes to « More » when it leaves. */
function SaveAct({ doc, saving, tight, next, main }: { /** False where another word is the main one. */ main: boolean; doc: CanvasDoc; saving: Saving; tight: boolean; next: RefObject<HTMLButtonElement | null> }) {
  const t = useT(canvasWords);
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const here = place.current;
    const after = next.current;
    return () => {
      if (here?.contains(document.activeElement)) after?.focus();
    };
  }, [next]);
  // The first save of an opened file never touches it, and the button says so.
  const copies = doc.sourcePath !== null && !saving.again && !tight;
  return (
    <div ref={place} className="cv-save">
      <Button kind={main ? "solid" : "quiet"} busy={saving.busy} done={saving.done} past={t("saved")} onPress={saving.save} data-testid="cv-save">
        {t(copies ? "saveCopy" : "save")}
      </Button>
    </div>
  );
}

interface Props {
  doc: CanvasDoc;
  docs: DocSummary[];
  saving: Saving;
  readOnly: boolean;
  canEdit: boolean;
  /** Little room: redo and the earlier requests go in « More », and Save has one word. */
  tight: boolean;
  /** Proposals wait: they are decided first, and Save comes back after. */
  waiting: boolean;
  barRef: Ref<HTMLElement>;
  moreRef: RefObject<HTMLButtonElement | null>;
  /** Where the editor puts its tools; on a phone they stand under the document. */
  tools: ReactNode;
  earlier: boolean;
  onEarlier: () => void;
  /** What is done to the whole of it, last in « More ». */
  whole: MenuItem[];
  onHistory: () => void;
  onFind: () => void;
  onZoom: () => void;
  onChoose: (id: string) => void;
  onNew: () => void;
  onReveal: (path: string) => void;
  onClose: () => void;
}

export function TopPanes({ doc, docs, saving, readOnly, canEdit, tight, waiting, barRef, moreRef, tools, earlier, onEarlier, whole, onHistory, onFind, onZoom, onChoose, onNew, onReveal, onClose }: Props) {
  const t = useT(canvasWords);
  const tFind = useT(findWords);
  const keys = useSettings().shortcuts;
  const slow = useSlow(saving.busy);
  // A paired phone has one page and no home.
  const home = useMe().kind !== "phone";
  // An email is written to be sent.
  const sender = senderOf(useConnectors());
  const sends = doc.content.kind === "email" && sender !== null;
  const undo = () => void actions.undo(doc.id).catch(() => undefined);
  const redo = () => void actions.redo(doc.id).catch(() => undefined);

  const before: MenuItem[] = [];
  if (tight) before.push({ id: "earlier", label: t("earlier"), icon: "chat", checked: earlier || undefined, onPress: onEarlier });
  if (tight && !readOnly) before.push({ id: "redo", label: t("redo"), icon: "redo", keys: keys.redo, why: doc.canRedo ? undefined : t("noRedo"), onPress: redo });
  if (doc.content.kind !== "source") before.push({ id: "find", label: tFind(readOnly ? "menuRead" : "menu"), icon: "search", keys: keys.search, onPress: onFind });
  if (!readOnly) {
    before.push({ id: "as", label: t("saveCopyAs"), icon: "copy", onPress: () => saving.ask({ kind: "copy" }) });
    if (originalFormat(doc)) before.push({ id: "over", label: t("saveOver"), icon: "file", onPress: () => saving.ask({ kind: "over" }) });
  }
  if (doc.content.kind !== "source" || isForm(doc.content)) before.push({ id: "history", label: t("history"), icon: "history", onPress: onHistory });
  // Under a narrow bar a text fills the room already; a slide is small there.
  if (!tight || doc.content.kind === "slides") before.push({ id: "zoom", label: t("zoom"), icon: "expand", onPress: onZoom });

  return (
    <header ref={barRef} className="cv-top">
      <div className="cv-top-name">
        {home && <IconButton icon="back" label={t("back")} onPress={() => go({ page: "home" })} />}
        <Name doc={doc} readOnly={readOnly} saving={slow} />
        <DocTabs docs={docs} activeId={doc.id} onChoose={onChoose} />
        <Lost key={doc.id} doc={doc} />
      </div>
      <div className="cv-top-acts">
        {/* « Save » comes and goes, so it stands first: nothing else ever moves, least of all under a press. */}
        {!readOnly && !waiting && (saving.state !== "saved" || saving.done) && <SaveAct doc={doc} saving={saving} tight={tight} next={moreRef} main={!sends} />}
        {!readOnly && <IconButton icon="undo" label={t("undo")} keys={keys.undo} why={doc.canUndo ? undefined : t("noUndo")} onPress={undo} />}
        {!readOnly && !tight && <IconButton icon="redo" label={t("redo")} keys={keys.redo} why={doc.canRedo ? undefined : t("noRedo")} onPress={redo} />}
      </div>
      {tools}
      <div className="cv-top-acts" role="toolbar" aria-label={t("region")}>
        {!tight && <IconButton icon="chat" label={t("earlier")} expanded={earlier} onPress={onEarlier} data-testid="cv-earlier" />}
        <ExportMenu doc={doc} saving={saving} before={before} whole={whole} canEdit={canEdit} moreRef={moreRef} onNew={onNew} onReveal={onReveal} onClose={onClose} />
        <span className="unseen" role="status">{slow ? t("saving") : ""}</span>
      </div>
    </header>
  );
}

/** What the opener could not keep: a sign beside the name, its list one press away. */
function Lost({ doc }: { doc: CanvasDoc }) {
  const t = useT(canvasWords);
  const say = useSay();
  const [open, setOpen] = useState(false);
  const sign = useRef<HTMLButtonElement>(null);
  if (doc.warnings.length === 0) return null;
  const title = t(doc.warnings.length === 1 ? "warnTitleOne" : "warnTitle");
  return (
    <>
      <IconButton ref={sign} icon="warning" tone="warning" label={title} expanded={open} onPress={() => setOpen((now) => !now)} data-testid="cv-lost" />
      <Popover open={open} onClose={() => setOpen(false)} anchor={sign.current} label={title} className="cv-lost">
        <h2>{title}</h2>
        <ul>{doc.warnings.map((one) => <li key={one.en}>{say(one)}</li>)}</ul>
      </Popover>
    </>
  );
}
