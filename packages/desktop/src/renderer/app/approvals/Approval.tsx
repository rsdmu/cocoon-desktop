import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Approval, Connector, LocaleCode } from "@cocoon/shared";
import { Button, Icon, Pixels } from "@cocoon/kit";
import { useSay, useT } from "../../i18n/index.js";
import { actWords, approvalWords } from "../../i18n/approvals.js";
import { toastError } from "../../client/say.js";
import { client, useConnectors, useLink, useLocale, useMe } from "../../client/store.js";
import "./Approval.css";

/** The time left is said only when it presses. */
const PRESSING_MS = 120_000;

/** Milliseconds left, renewed each second under two minutes, and not at all before. */
function useTimeLeft(expiresAt: string, waiting: boolean): number {
  const [now, setNow] = useState(Date.now);
  const left = Date.parse(expiresAt) - now;
  useEffect(() => {
    if (!waiting || !(left > 0)) return;
    const wait = left > PRESSING_MS ? Math.min(left - PRESSING_MS, 2 ** 31 - 1) : 1000;
    const timer = window.setTimeout(() => setNow(Date.now()), wait);
    return () => window.clearTimeout(timer);
  }, [left, waiting]);
  return left;
}

function timeWords(ms: number, locale: LocaleCode): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const unit = (n: number, name: "minute" | "second") =>
    new Intl.NumberFormat(locale === "fr" ? "fr-CA" : "en-CA", { style: "unit", unit: name, unitDisplay: "short" }).format(n);
  return seconds >= 60 ? `${unit(Math.floor(seconds / 60), "minute")} ${unit(seconds % 60, "second")}` : unit(seconds, "second");
}

/** Someone in the middle of a sentence keeps it: the card is then only announced. */
function mayTakeFocus(card: HTMLElement): boolean {
  const at = document.activeElement;
  if (!(at instanceof HTMLElement) || at === document.body || !card.closest(".ch-chat")?.contains(at)) return false;
  const typed = at instanceof HTMLTextAreaElement || at instanceof HTMLInputElement ? at.value : at.isContentEditable ? at.textContent : "";
  return !typed?.trim();
}

/**
 * The lines of the card. One is left out only by its name, and only when its words stand elsewhere on
 * the card: the message in its own place, the account beside « Through ». The fingerprint of a file is
 * for the gateway, which checks it: nobody reads it. A plugin names its own lines, so all of them stay.
 */
function shownOf({ actionType, facts, payloadPreview }: Approval, connector: Connector | undefined) {
  if (actionType !== "send_email" && actionType !== "upload_file") return { facts, preview: payloadPreview };
  const account = connector && (connector.account ? `${connector.name} (${connector.account})` : connector.name);
  const same = (name: string, words: string | undefined) => facts.some(({ label, value }) => label.en === name && value === words);
  const out = new Set(["File fingerprint"]);
  if (same("Message", payloadPreview)) out.add("Message");
  if (same("Destination", account)) out.add("Destination");
  return { facts: facts.filter(({ label }) => !out.has(label.en)), preview: same("File", payloadPreview) ? "" : payloadPreview };
}

/** How it ended: one line, and what it means for the person. */
function Outcome({ icon, title, line }: { icon: ReactNode; title: string; line?: string }) {
  return (
    <div className="ap-outcome" role="status">
      {icon}
      <p>{title}{line && <span className="ap-second">{line}</span>}</p>
    </div>
  );
}

/**
 * What is about to leave the computer, whole, and the yes or no. It works like an alert that
 * does not trap: it is announced, it takes the focus of someone who was in the conversation, and
 * never puts it on a button, so that a key pressed too soon says nothing.
 */
export function ApprovalCard({ approval }: { approval: Approval }) {
  const t = useT(approvalWords);
  const say = useSay();
  const locale = useLocale();
  const me = useMe();
  const link = useLink();
  const id = useId();
  const card = useRef<HTMLElement>(null);
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [announced, setAnnounced] = useState("");

  const left = useTimeLeft(approval.expiresAt, approval.status === "pending");
  const status = approval.status === "pending" && left <= 0 ? "expired" : approval.status;
  const pending = status === "pending";
  const words = actWords[approval.actionType][locale];
  const connector = useConnectors().find((one) => one.id === approval.connectorId);

  useEffect(() => {
    if (!pending || !card.current) return;
    if (mayTakeFocus(card.current)) card.current.focus({ preventScroll: true });
    else setAnnounced(t("announced", { title: words.ask }));
    // Once, when it comes.
  }, []);

  // The buttons go with the answer: the focus stays on the card and is not lost.
  const wasPending = useRef(pending);
  useEffect(() => {
    if (wasPending.current && !pending && document.activeElement === document.body) card.current?.focus({ preventScroll: true });
    wasPending.current = pending;
  }, [pending]);

  const decide = (yes: boolean) => {
    if (busy) return;
    setBusy(yes ? "yes" : "no");
    client().decide(approval.id, yes).catch(toastError).finally(() => setBusy(null));
  };

  // What the facts already give is not said twice.
  const missing = (value: string | undefined) => (value && !approval.facts.some((fact) => fact.value.includes(value)) ? value : "");
  const target = missing(approval.targetDescription);
  const through = connector && [connector.name, connector.account].filter(Boolean).join(" · ");
  const { facts, preview } = shownOf(approval, connector);
  return (
    <section
      ref={card}
      className="ap-card"
      data-status={status}
      data-asks={(pending && me.scope.canApprove) || undefined}
      data-testid="approval"
      role={pending ? "alertdialog" : "group"}
      aria-modal={pending ? false : undefined}
      aria-labelledby={pending ? `${id}-title` : undefined}
      aria-label={pending ? undefined : approval.title || words.act}
      aria-describedby={pending ? `${id}-facts` : undefined}
      tabIndex={-1}
    >
      {pending && (
        <>
          <h3 id={`${id}-title`}>{words.ask}</h3>
          <dl id={`${id}-facts`} className="ap-facts" aria-label={t("leaves")}>
            {target && <div><dt>{t("to")}</dt><dd>{target}</dd></div>}
            {facts.map((fact, i) => <div key={i}><dt>{say(fact.label)}</dt><dd>{fact.value}</dd></div>)}
            {through && <div><dt>{t("through")}</dt><dd>{through}</dd></div>}
          </dl>
          {preview && <pre className="ap-preview" tabIndex={0} role="region" aria-label={t("preview")}>{preview}</pre>}
        </>
      )}

      {pending && me.scope.canApprove && (
        <>
          <p className="ap-second">{link === "off" ? t("offline") : words.after}</p>
          {left <= PRESSING_MS && <p className="ap-time" role="timer">{t("timeLeft", { time: timeWords(left, locale) })}</p>}
          <div className="ap-acts">
            <Button busy={busy === "no"} onPress={() => decide(false)}>{t("deny")}</Button>
            <Button kind={approval.actionType === "delete_file" ? "danger" : "solid"} busy={busy === "yes"} why={link === "off" ? t("offline") : undefined} onPress={() => decide(true)}>{words.act}</Button>
          </div>
        </>
      )}
      {pending && !me.scope.canApprove && <Outcome icon={<Icon name="computer" />} title={t("decideOnComputer")} line={t("decideLine")} />}
      {status === "approved" && <Outcome icon={<Pixels />} title={words.doing} />}
      {status === "done" && <Outcome icon={<Icon name="check" className="ap-good" />} title={words.done} line={approval.resultText || approval.targetDescription} />}
      {status === "denied" && <Outcome icon={<Icon name="close" />} title={t("denied")} line={t("deniedLine")} />}
      {status === "expired" && <Outcome icon={<Icon name="history" />} title={t("expired")} line={t("expiredLine")} />}
      {status === "failed" && <Outcome icon={<Icon name="warning" className="ap-bad" />} title={t("failed")} line={[approval.resultText, t("failedLine")].filter(Boolean).join(" ")} />}
      <span className="ap-read" role="alert">{announced}</span>
    </section>
  );
}
