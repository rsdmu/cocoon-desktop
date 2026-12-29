import { memo, useEffect, useRef, useState } from "react";
import type { Approval, Attachment, ChangeSet, ChatMessage, DocSummary, Selection } from "@cocoon/shared";
import { Button, Chip, IconButton, toast, type IconName } from "@cocoon/kit";
import { plural, useSay, useT } from "../../i18n/index.js";
import { chatWords, counted } from "../../i18n/chat.js";
import { actions, useLocale, usePlugins } from "../../client/store.js";
import { toClipboard } from "../copy.js";
import { ApprovalCard } from "../approvals/Approval.js";
import { tell } from "../areas.js";
import { ChangeCard, DocCard, ownChanges } from "./ChangeCard.js";
import { Compared, comparedText } from "./Compared.js";
import { copied as wordsShown } from "./copied.js";
import { Failure, putBack } from "./Failure.js";
import { Markdown } from "./markdown.js";
import { Offer, Remembered, UsedMemory } from "./Memory.js";
import { SignName } from "./SignName.js";
import { Sources } from "./Sources.js";
import { StepsLine, StepsList, useSince } from "./StepsLine.js";
import "./Message.css";

export interface MessageProps {
  message: ChatMessage;
  /** The proposals it names. An answer tried again keeps its id, and names the new ones. */
  changeSet: ChangeSet | undefined;
  /** False when a later answer names the same proposals: they are not told twice. */
  tells: boolean;
  approvals: Approval[];
  docs: DocSummary[];
  /** The document on the page, if one is. */
  inSight: string | null;
  /** The request this answer is for: what « Edit my request » gives back. */
  request: ChatMessage | undefined;
  last: boolean;
  canEdit: boolean;
}

const ATTACHED: Record<Attachment["kind"], IconName> = { file: "file", folder: "folder", upload: "attach", connector: "plug", doc: "text-doc" };

function CommandChip({ command }: { command: NonNullable<ChatMessage["command"]> }) {
  const say = useSay();
  const plugin = usePlugins().find((one) => one.id === command.pluginId);
  const found = plugin?.manifest.commands?.find((one) => one.id === command.commandId);
  return <li><Chip icon="slash" label={found ? say(found.title) : command.commandId} /></li>;
}

function short(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line;
}

const reveal = (selection: Selection) => {
  tell("reveal", { docId: selection.docId, blockId: selection.blockIds?.[0], range: selection.range, slideId: selection.slideId, asked: true });
};

function Mine({ message }: { message: ChatMessage }) {
  const t = useT(chatWords);
  const { attachments, selection, command } = message;
  return (
    <>
      {(attachments.length > 0 || selection || command) && (
        <ul className="ch-tags" aria-label={t("attached")}>
          {command && <CommandChip command={command} />}
          {selection && (
            <li><Chip icon="quote" label={t("selected", { text: short(selection.text) || selection.range?.a1 || "" })} onPress={() => reveal(selection)} /></li>
          )}
          {attachments.map((one, i) => <li key={i}><Chip icon={ATTACHED[one.kind]} label={one.name} /></li>)}
        </ul>
      )}
      {message.text && <p className="ch-mine-text">{message.text}</p>}
    </>
  );
}

function CopyAct({ words }: { words: () => Parameters<typeof toClipboard>[0] }) {
  const t = useT(chatWords);
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await toClipboard(words());
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // The Word pane or a browser can refuse the clipboard.
      toast({ text: t("copyFailed"), tone: "warning" });
    }
  };
  return (
    <>
      <IconButton icon={copied ? "check" : "copy"} label={copied ? t("copied") : t("copy")} onPress={copy} />
      <span className="ch-read" role="status">{copied ? t("copied") : ""}</span>
    </>
  );
}

/** The answer was given in doubt: its request may have been an order. The act goes with the first press. */
function ChangeAct({ message }: { message: ChatMessage }) {
  const t = useT(chatWords);
  const [busy, setBusy] = useState(false);
  const place = useRef<HTMLDivElement>(null);
  const change = () => {
    const log = place.current?.closest<HTMLElement>(".ch-log");
    setBusy(true);
    actions.change(message.sessionId, message.id).then(
      // The word goes: the focus stays where the change is told.
      () => requestAnimationFrame(() => { if (document.activeElement === document.body) log?.focus({ preventScroll: true }); }),
      () => setBusy(false),
    );
  };
  return <div ref={place}><Button busy={busy} onPress={change}>{t("changeIt")}</Button></div>;
}

function Unread({ names, more }: NonNullable<ChatMessage["filesUnread"]>) {
  const t = useT(chatWords);
  return <p className="ch-stopped">{t("unread", { files: names.join(", ") + (more ? ` ${t("andMore", { n: more })}` : "") })}</p>;
}

/** The same request, once more. */
function useRetry(message: ChatMessage): [boolean, () => void] {
  const [again, setAgain] = useState(false);
  const retry = () => {
    if (again) return;
    setAgain(true);
    // The store says in a toast why it failed.
    actions.retry(message.id).catch(() => undefined).finally(() => setAgain(false));
  };
  return [again, retry];
}

/** What was said in a meeting is named by its second, which leads there. */
const momentsOf = ({ sessionId, citations }: ChatMessage) => citations.map((citation) => (citation.at === undefined ? undefined : (
  <Chip label={citation.location} onPress={() => tell("citation", { sessionId, citation })} />
)));

function Answer({ message, changeSet, tells, approvals, docs, inSight, request, last, canEdit }: MessageProps) {
  const t = useT(chatWords);
  const [again, ask] = useRetry(message);
  const [told, setTold] = useState(false);
  const locale = useLocale();
  const { steps, compared, remembered, offer, used, filesLeft, leftOut } = message;
  const streaming = message.status === "streaming";
  // What the person stopped did not fail.
  const failedStep = message.status !== "stopped" && steps.some((step) => step.status === "failed");
  // Those of the document in sight are read, and decided, in it.
  const elsewhere = tells && changeSet && changeSet.docId !== inSight && ownChanges(changeSet).length > 0 ? changeSet : null;

  const waits = approvals.some((one) => one.status === "pending");
  // Sent, refused or too late: its card says how it ended. « Check it, then approve » is no longer true, and a no is not a failure.
  const ended = !streaming && !waits && approvals.some((one) => one.actionType === "send_email" || one.actionType === "upload_file");
  const text = ended ? "" : message.text;
  const shown = useRef<HTMLDivElement>(null);
  const mayRetry = last && canEdit && !streaming && !waits ? ask : undefined;
  const nameOf = (id: string) => docs.find((one) => one.id === id)?.title || t("docMade");
  // What is in sight, or shown whole by an approval, is not announced again.
  const made = message.docId && message.docId !== inSight && !approvals.length && changeSet?.docId !== message.docId ? message.docId : null;
  // Once the words come they show the work themselves; an approval says that it waits.
  const busyStep = steps.some((step) => step.status === "running" || step.status === "waiting");
  const since = useSince(message);
  const working = streaming && !waits && (!message.text || busyStep);
  return (
    <>
      {text && <Markdown ref={shown} text={text} streaming={streaming} sources={message.citations.length} moments={momentsOf(message)} />}
      {(working || (!streaming && failedStep && !ended)) && <StepsLine steps={steps} working={streaming} since={since} />}
      {message.asksName && last && canEdit && (streaming || message.status === "done") && <SignName message={message} />}
      {compared && <Compared sessionId={message.sessionId} compared={compared} />}
      {/* Each difference already leads to its place. */}
      {!compared && <Sources sessionId={message.sessionId} citations={message.citations.filter(({ at }) => at === undefined)} />}
      {!compared && used && used.length > 0 && <UsedMemory used={used} />}
      {!streaming && made && <DocCard docId={made} name={nameOf(made)} />}
      {elsewhere && <ChangeCard changeSet={elsewhere} name={nameOf(elsewhere.docId)} />}
      {approvals.map((approval) => <ApprovalCard key={approval.id} approval={approval} />)}
      {message.status === "done" && message.filesUnread && <Unread {...message.filesUnread} />}
      {message.status === "stopped" && <p className="ch-stopped">{t("stopped")}</p>}
      {message.status === "done" && filesLeft ? <p className="ch-stopped">{plural(locale, filesLeft, ...counted.left[locale])}</p> : null}
      {message.status === "done" && leftOut ? <p className="ch-stopped">{plural(locale, leftOut, ...counted.leftOut[locale])}</p> : null}
      {message.status === "failed" && message.error && <Failure error={message.error} request={request} onRetry={mayRetry} />}
      {message.mayChange && last && canEdit && !streaming && <ChangeAct message={message} />}
      {!streaming && <Remembered message={message} />}
      {!streaming && offer && !remembered && last && canEdit && <Offer message={message} offer={offer} />}
      {told && <StepsList steps={steps} />}
      {!streaming && (text || compared || ended || message.status === "stopped") && (
        <div className="ch-acts" data-last={last || undefined}>
          {(text || (compared && compared.differences.length > 0)) && <CopyAct words={() => (compared ? { text: `${text}\n\n${comparedText(compared, t)}`.trim() } : wordsShown(shown.current!))} />}
          {mayRetry && message.status !== "failed" && <IconButton icon="retry" label={t("tryAgain")} busy={again} onPress={mayRetry} />}
          {mayRetry && request?.text && message.status !== "failed" && <IconButton icon="edit" label={t("editRequest")} onPress={() => putBack(request)} />}
          {steps.length > 0 && (!failedStep || ended) && <IconButton icon="list" label={t("stepsDone")} expanded={told} onPress={() => setTold(!told)} />}
        </div>
      )}
    </>
  );
}

/** All it proposed was refused: what it said is over, and what one does next is a press away. */
function Refused({ message, request }: { message: ChatMessage; request: ChatMessage | undefined }) {
  const t = useT(chatWords);
  const [again, retry] = useRetry(message);
  return (
    <div className="ch-refused">
      <Button busy={again} onPress={retry}>{t("tryAgain")}</Button>
      {request?.text && <Button kind="plain" onPress={() => putBack(request)}>{t("editRequest")}</Button>}
    </div>
  );
}

function sameList(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((one, i) => Object.is(one, b[i]));
}

/** Only the answer being written is drawn again when a word comes. */
export const Message = memo(
  function Message(props: MessageProps) {
    const t = useT(chatWords);
    const mine = props.message.role === "user";
    // Decided in the document, it says nothing more: « Accept or reject it » would be false.
    const own = props.changeSet;
    const here = own !== undefined && own.docId === props.inSight;
    const waits = here && own.changes.some((one) => one.status === "pending");
    const decided = here && !waits;
    const refused = decided && props.last && props.canEdit && props.message.status === "done" && own.changes.length > 0 && own.changes.every((one) => one.status === "rejected");
    return (
      <li className="ch-message" data-mine={mine || undefined} data-waits={waits || undefined} data-settled={(decided && !refused) || undefined} data-status={props.message.status} data-message={props.message.id}>
        <span className="ch-read">{t(mine ? "you" : "cocoon")}</span>
        {mine ? <Mine message={props.message} /> : refused ? <Refused message={props.message} request={props.request} /> : <Answer {...props} />}
      </li>
    );
  },
  (a, b) =>
    a.message === b.message && a.docs === b.docs && a.inSight === b.inSight && a.request === b.request && a.last === b.last && a.canEdit === b.canEdit &&
    a.changeSet === b.changeSet && a.tells === b.tells && sameList(a.approvals, b.approvals),
);
