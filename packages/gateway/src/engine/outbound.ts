import { blockText, type Approval, type CanvasDoc, type Connector, type ExportFormat } from "@cocoon/shared";
import { approvalFacts } from "../connectors/approval.js";
import { GatewayError } from "../ports.js";
import { fold } from "./language.js";
import { addressesIn } from "./material.js";
import { check, orStop, type Run } from "./run.js";
import { FACT, SAY, STEP } from "./words.js";

/**
 * What leaves this computer. No model is asked anything here: the person's words started it,
 * the open work is the content, the approval shows it line by line.
 */
type Action = "send_email" | "upload_file";

function connectorFor(run: Run, action: Action): Connector | null {
  const t = fold(run.input.text);
  const usable = run.deps.connectors
    .list()
    .filter((c) => c.id !== "browser" && c.state === "on" && !c.readOnly && c.capabilities.some((k) => k.access === "write" && k.enabled && (action === "send_email" ? /mail|send/ : /file|upload|drive/).test(k.id)));
  if (/\b(?:google|gmail|google drive)\b/.test(t) || (/\bdrive\b/.test(t) && !/onedrive/.test(t))) return usable.find((c) => c.id === "google_workspace") ?? null;
  if (/\b(?:microsoft|outlook|onedrive|sharepoint|365)\b/.test(t)) return usable.find((c) => c.id === "microsoft_365") ?? null;
  return usable[0] ?? null;
}

const bodyOf = (doc: CanvasDoc): string => (doc.content.kind === "email" ? doc.content.email.blocks.map((b) => (b.type === "list_item" ? `- ${blockText(b)}` : blockText(b))).join("\n\n") : "");

export async function sendEmail(run: Run): Promise<void> {
  const { live, locale, doc } = run;
  if (doc?.content.kind !== "email") return live.note(SAY.noEmail(locale));
  live.message.docId = doc.id;
  const { email } = doc.content;
  const named = addressesIn(run.input.text);
  const to = named.length ? named : email.to.map((t) => addressesIn(t)[0] ?? "").filter(Boolean);
  // An address that cannot be read must not be dropped in silence.
  if (!to.length || (!named.length && to.length < email.to.length)) return live.note(SAY.noRecipient(locale));
  const connector = connectorFor(run, "send_email");
  if (!connector) return live.note(SAY.sendOff(locale));
  const payload = { to, cc: email.cc, subject: email.subject, body: bodyOf(doc) };
  await approveAndAct(run, connector, "send_email", payload, {
    title: SAY.askSend(locale, to.join(", "), connector.name),
    target: to.join(", "),
    preview: payload.body,
    step: STEP.sending,
    done: SAY.sent(locale, to.join(", ")),
    failed: (why) => SAY.sendFailed(locale, why),
  });
}

const FORMAT_OF: Partial<Record<CanvasDoc["content"]["kind"], ExportFormat>> = { text: "docx", sheet: "xlsx", slides: "pptx", email: "eml" };

export async function uploadDoc(run: Run): Promise<void> {
  const { live, locale, doc } = run;
  if (!doc) return live.note(SAY.noDocUpload(locale));
  live.message.docId = doc.id;
  const connector = connectorFor(run, "upload_file");
  if (!connector) return live.note(SAY.uploadOff(locale));
  const format = FORMAT_OF[doc.content.kind];
  const source = format ? null : run.deps.docs.source(doc.id);
  const file = format ? await orStop(run.signal, run.deps.docs.download(doc.id, format, false)) : { bytes: source!.bytes, mime: source!.mime, fileName: `${doc.title}${source!.mime === "application/pdf" ? ".pdf" : ""}` };
  const name = file.fileName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").trim().slice(0, 200);
  await approveAndAct(run, connector, "upload_file", { name, mimeType: file.mime.split(";")[0]!.trim(), contentBase64: file.bytes.toString("base64") }, {
    title: SAY.askUpload(locale, name, connector.name),
    target: connector.name,
    preview: name,
    step: STEP.uploading,
    done: SAY.uploaded(locale, name, connector.name),
    failed: (why) => SAY.uploadFailed(locale, why),
  });
}

interface Wording {
  title: string;
  target: string;
  preview: string;
  step: typeof STEP.sending;
  done: string;
  failed: (why: string) => string;
}

async function approveAndAct(run: Run, connector: Connector, action: Action, payload: Record<string, unknown>, say: Wording): Promise<void> {
  const { live, locale } = run;
  let facts: Approval["facts"];
  try {
    facts = approvalFacts(action, payload);
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    return live.note(say.failed(error.words[locale]));
  }
  facts.push({ label: FACT.destination, value: connector.account ? `${connector.name} (${connector.account})` : connector.name });
  live.note(say.title);
  const approval = await waitForYes(run, {
    actionType: action,
    connectorId: connector.id,
    title: say.title,
    summary: say.title,
    targetDescription: say.target,
    payloadPreview: say.preview,
    facts,
  });
  if (!approval) return;
  const step = live.step("connector", say.step);
  try {
    // Once it has left, it cannot be called back: a stop from here on does not hide what happened.
    const { resultText } = await run.deps.connectors.act({ connectorId: connector.id, approvalId: approval.id, action, payload });
    run.deps.approvals.finish(approval.id, true, resultText);
    live.mark(step, "done");
    live.note(say.done);
  } catch (error) {
    const why = error instanceof GatewayError ? error.words[locale] : SAY.unread(locale, connector.name);
    try {
      run.deps.approvals.finish(approval.id, false, why);
    } catch {
      // Already settled by the connector: the words below still say what happened.
    }
    live.mark(step, "failed", why);
    live.note(say.failed(why));
  }
}

/** Shows the approval and waits. Null: refused or expired, and the person was told. */
export async function waitForYes(run: Run, input: Omit<Approval, "id" | "status" | "createdAt" | "expiresAt" | "sessionId" | "messageId">): Promise<Approval | null> {
  const { live, locale } = run;
  check(run);
  const step = live.step("approval", STEP.approval);
  live.mark(step, "waiting");
  const { approval, decided } = run.deps.approvals.ask({ ...input, sessionId: run.session.id, messageId: live.message.id });
  live.message.approvalId = approval.id;
  live.flush();
  live.save();
  const answer = await orStop(run.signal, decided);
  check(run);
  live.mark(step, answer.status === "approved" ? "done" : "failed");
  if (answer.status === "approved") return answer;
  live.note(answer.status === "expired" ? SAY.expired(locale) : SAY.denied(locale));
  return null;
}
