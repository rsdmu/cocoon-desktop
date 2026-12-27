import { useEffect, useRef, useState } from "react";
import type { Change, DocOp, EmailContent } from "@cocoon/shared";
import { Button, Icon, IconButton, toast } from "@cocoon/kit";
import { useT, when } from "../../../i18n/index.js";
import { emailWords } from "../../../i18n/email.js";
import { actions, useConnectors, useLocale, useMe, useSession } from "../../../client/store.js";
import { hrefOf, type EditorProps } from "../../areas.js";
import { useTimeLeft } from "../../approvals/timeLeft.js";
import { useZoom } from "../context.js";
import { choose, useChosen } from "../chosen.js";
import { BlocksEditor } from "../text/BlocksEditor.js";
import { AddressField } from "./AddressField.js";
import { bodyFor, hasWords, nameOf, senderOf } from "./address.js";
import "./EmailEditor.css";

type Fields = { to?: string[]; cc?: string[]; subject?: string };

export function EmailEditor({ doc, sessionId, changeSets, readOnly }: EditorProps) {
  const t = useT(emailWords);
  const { zoom } = useZoom();
  const [copied, setCopied] = useState(false);
  if (doc.content.kind !== "email") return null;
  const email = doc.content.email;
  // A copy to somebody is rare: its line comes when it is asked for.
  const cc = copied || email.cc.length > 0;

  // A failed write has already been said by the store.
  const edit = (ops: DocOp[], step = false) => void actions.edit(doc.id, ops, { step }).catch(() => undefined);
  const set = (fields: Fields) => edit([{ op: "set_email", ...fields }]);
  const fields = changeSets.flatMap((one) => one.changes.filter((c) => c.status === "pending" && c.op.op === "set_email").map((change) => ({ setId: one.id, change })));
  const proposals = (name: keyof Fields) => fields
    .filter(({ change }) => change.op.op === "set_email" && firstOf(change.op) === name)
    .map(({ setId, change }) => <FieldProposal key={change.id} change={change} email={email} readOnly={readOnly} />);

  return (
    <div className="cv-mail">
      <article className="cv-mail-sheet" aria-label={t("email")} style={{ zoom }}>
        <input
          className="cv-mail-subject" aria-label={t("subject")} value={email.subject} readOnly={readOnly} placeholder={readOnly ? t("noSubject") : t("subject")}
          onChange={(e) => set({ subject: e.target.value })}
        />
        {proposals("subject")}
        <div className="cv-mail-people">
          <AddressField
            label={t("to")} value={email.to} readOnly={readOnly} onChange={(to) => set({ to })}
            end={!cc && !readOnly && <Button kind="plain" onPress={() => setCopied(true)}>{t("cc")}</Button>}
          />
          {proposals("to")}
          {cc && <AddressField label={t("cc")} value={email.cc} readOnly={readOnly} autoFocus={copied} onChange={(cc) => set({ cc })} />}
          {proposals("cc")}
        </div>
        <div className="cv-mail-body">
          <BlocksEditor
            compact docId={doc.id} sessionId={sessionId} blocks={email.blocks} onOps={edit} changeSets={changeSets}
            readOnly={readOnly} label={t("body")} placeholder={t("body")}
          />
        </div>
        {email.replyTo && <Received message={email.replyTo} />}
        <Foot docId={doc.id} sessionId={sessionId} email={email} readOnly={readOnly} />
      </article>
    </div>
  );
}

/** One proposal is drawn once, under the first field it changes. */
const firstOf = (fields: Fields): keyof Fields => (fields.subject !== undefined ? "subject" : fields.to ? "to" : "cc");

function FieldProposal({ change, email, readOnly }: { change: Change; email: EmailContent; readOnly: boolean }) {
  const t = useT(emailWords);
  const chosen = useChosen() === change.id;
  if (change.op.op !== "set_email") return null;
  const op = change.op;
  const people = (list: string[]) => list.map(nameOf).join(", ") || t("none");
  const lines: Array<{ name: string; now: string; after: string }> = [];
  if (op.to) lines.push({ name: t("to"), now: people(email.to), after: people(op.to) });
  if (op.cc) lines.push({ name: t("cc"), now: people(email.cc), after: people(op.cc) });
  if (op.subject !== undefined) lines.push({ name: t("subject"), now: email.subject || t("noSubject"), after: op.subject });
  return (
    <section className="cv-mail-proposal" data-change={change.id} aria-label={t("proposed")} aria-current={chosen || undefined} onClick={readOnly ? undefined : () => choose(change.id)}>
      {lines.map((line) => (
        <div key={line.name} className="cv-mail-diff">
          {lines.length > 1 && <p className="cv-mail-diff-name">{line.name}</p>}
          <p><span className="cv-mail-sr">{t("now")}: </span><del>{line.now}</del></p>
          <p><span className="cv-mail-sr">{t("after")}: </span><ins>{line.after}</ins></p>
        </div>
      ))}
      {change.reason && <p className="cv-mail-why">{change.reason}</p>}
    </section>
  );
}

function Received({ message }: { message: NonNullable<EmailContent["replyTo"]> }) {
  const t = useT(emailWords);
  const locale = useLocale();
  const date = Number.isNaN(Date.parse(message.date)) ? message.date : when(locale, message.date);
  return (
    <details className="cv-mail-received">
      <summary>
        <Icon name="chevron-right" />
        <span>{t("received", { from: message.from })}</span>
        <time>{date}</time>
      </summary>
      <div>
        <p className="cv-mail-received-subject">{message.subject || t("noSubject")}</p>
        <p className="cv-mail-received-text">{message.text}</p>
      </div>
    </details>
  );
}

function Foot({ docId, sessionId, email, readOnly }: { docId: string; sessionId: string; email: EmailContent; readOnly: boolean }) {
  const t = useT(emailWords);
  const me = useMe();
  const sender = senderOf(useConnectors());
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  const { asking, sent, begin } = useQuestion(sessionId, docId);

  const copy = async () => {
    const { text, html } = bodyFor(email.blocks);
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
      } else await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast({ text: t("copyFailed"), tone: "danger" });
    }
  };
  // It names no address: one that is written here would be taken for a recipient, the person's own too.
  // It only asks: the question at the foot of the page shows what leaves, from where, and has the last word.
  const send = (account: string) => begin(actions.send(sessionId, { docId, text: t("ask", { account }) }));

  return (
    <footer className="cv-mail-foot">
      <IconButton icon={copied ? "check" : "copy"} label={t(copied ? "copied" : "copy")} onPress={() => void copy()} />
      <span className="cv-mail-sr" role="status">{copied ? t("copied") : ""}</span>
      {!sender && !readOnly && me.kind !== "phone" && <Button kind="plain" href={hrefOf({ page: "connections" })}>{t("connect")}</Button>}
      {sender && !readOnly && asking !== "asked" && (
        <Button kind={sent ? "plain" : "solid"} busy={asking === "coming"} why={email.to.length === 0 ? t("sendWhy") : hasWords(email) ? undefined : t("noWords")} onPress={() => send(sender.name)}>
          {t(sent ? "sendAgain" : "send")}
        </Button>
      )}
    </footer>
  );
}

type Asking = "no" | "coming" | "asked";

/** « Send » opens a question, and one at a time: from the press until it is answered there is no second press. */
function useQuestion(sessionId: string, docId: string): { asking: Asking; /** This email has left already. */ sent: boolean; begin: (sent: ReturnType<typeof actions.send>) => void } {
  const detail = useSession(sessionId);
  const [answerId, setAnswerId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const waiting = detail?.approvals.find((one) => one.status === "pending" && one.actionType === "send_email");
  const left = useTimeLeft(waiting?.expiresAt ?? "", waiting !== undefined);
  const asked = waiting !== undefined && left > 0;
  const preparing = answerId !== null && detail?.messages.some((one) => one.id === answerId && one.status === "streaming");
  const sent = detail?.approvals.some((one) => one.status === "done" && one.actionType === "send_email" && detail.messages.some((answer) => answer.id === one.messageId && answer.docId === docId)) ?? false;
  const mine = useRef(false);

  // The word that was pressed goes when the question comes: the keyboard goes to the question, never to one of its words.
  useEffect(() => {
    if (!asked || !mine.current) return;
    mine.current = false;
    if (document.activeElement === document.body) document.querySelector<HTMLElement>(".ap-card[data-asks]")?.focus({ preventScroll: true });
  }, [asked]);

  const begin = (asked: ReturnType<typeof actions.send>) => {
    mine.current = true;
    setSending(true);
    // A refusal is said by the store.
    asked.then(({ assistant }) => setAnswerId(assistant.id)).catch(() => { mine.current = false; }).finally(() => setSending(false));
  };
  return { asking: asked ? "asked" : sending || preparing ? "coming" : "no", sent, begin };
}
