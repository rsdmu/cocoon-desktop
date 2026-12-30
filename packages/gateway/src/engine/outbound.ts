import { blockText, type Approval, type CanvasDoc, type Connector, type ExportFormat } from "@cocoon/shared";
import { approvalFacts } from "../connectors/approval.js";
import { GatewayError } from "../ports.js";
import { fold } from "./language.js";
import { addressesAt, addressesIn, addressesOf, badAddressIn } from "./addresses.js";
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

const ROLES = [["bcc", "bcc|cci"], ["cc", "cc|copying|cop(?:y|ie)(?: conforme)?(?: to| à)?"], ["from", "from|depuis"], ["with", "with|using|avec|via"], ["to", "to|à|aux?"]] as const;
type Role = (typeof ROLES)[number][0];
/** The last such word before an address, with no other address or comma between. */
const ROLE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${ROLES.map(([, words]) => `(${words})`).join("|")})(?![\\p{L}\\p{N}])(?=[^,;@]*$)`, "giu");
const SAME_LIST = /^[\s,;<>"]*(?:(?:and|et|&)[\s<"]*)?$/i;
/** « bo@… in cc »: the word comes after. Not « marie@…, en copie à bo@… », where it speaks of the next one. */
const AFTER = /^[>"\s,]*(?:in|as|en)\s+(?:(bcc|cci)|cc|cop(?:y|ie))\b(?!\s*(?::|à|to\b|\S*@))/i;

/**
 * Who the request names, and in which place. « With marie@… » is the account that sends: an address of
 * the person's own, or one already in copy, is a recipient only after a clear « to ».
 */
function namedIn(text: string, known: string[]): Record<"to" | "cc" | "bcc", string[]> {
  const lists: Array<{ role: Role | undefined; people: string[] }> = [];
  let end = 0;
  for (const { address, index, end: until } of addressesAt(text)) {
    if (!address) continue;
    const gap = text.slice(end, index);
    const same = end > 0 && SAME_LIST.test(gap) ? lists.at(-1) : undefined;
    const list = same ?? { role: ROLES[[...gap.matchAll(ROLE)].at(-1)?.slice(1).findIndex(Boolean) ?? -1]?.[0], people: [] };
    if (!same) lists.push(list);
    list.people.push(address);
    end = until;
    const after = AFTER.exec(text.slice(end));
    if (after) list.role = after[1] ? "bcc" : "cc";
  }
  const isKnown = (address: string): boolean => known.some((one) => one.toLowerCase() === address.toLowerCase());
  const of = (role: Role): string[] => lists.filter((l) => l.role === role).flatMap((l) => l.people);
  const unsaid = lists.filter((l) => l.role === "with" || !l.role).flatMap((l) => l.people).filter((one) => !isKnown(one));
  return { to: [...of("to"), ...unsaid], cc: of("cc"), bcc: of("bcc") };
}

/** Each address once, in the first of the lists that has it. */
function once(...lists: string[][]): string[][] {
  const seen = new Set<string>();
  return lists.map((list) => list.filter((one) => !seen.has(one.toLowerCase()) && seen.add(one.toLowerCase())));
}

export async function sendEmail(run: Run): Promise<void> {
  const { live, locale, doc } = run;
  if (doc?.content.kind !== "email") return live.note(SAY.noEmail(locale));
  live.about(doc.id);
  const { email } = doc.content;
  const [written, copied] = [addressesOf(email.to), addressesOf(email.cc)];
  const own = run.deps.connectors.list().flatMap((c) => (c.account ? addressesIn(c.account) : []));
  const named = namedIn(run.input.text, [...own, ...copied.people]);
  const [to = [], cc = [], bcc = []] = once(named.to.length ? named.to : written.people, [...copied.people, ...named.cc], named.bcc);
  // An address that cannot be read must not be dropped in silence.
  const bad = badAddressIn(run.input.text) ?? copied.bad ?? (named.to.length ? null : written.bad);
  if (bad && (bad.includes("@") || bad === copied.bad)) return live.note(SAY.badAddress(locale, bad));
  if (!to.length || bad) return live.note(SAY.noRecipient(locale));
  const connector = connectorFor(run, "send_email");
  if (!connector) return live.note(SAY.sendOff(locale));
  const payload = { to, cc, ...(bcc.length ? { bcc } : {}), subject: email.subject, body: bodyOf(doc) };
  if (email.blocks.some((block) => block.type === "image")) live.note(SAY.picturesStay(locale));
  await approveAndAct(run, connector, "send_email", payload, {
    title: SAY.askSend(locale, to.join(", "), connector.name),
    target: to.join(", "),
    preview: payload.body,
    step: STEP.sending,
    done: SAY.sent(locale, to.join(", ")),
    failed: (why) => SAY.sendFailed(locale, why),
  });
}

const FORMAT_OF = { text: "docx", sheet: "xlsx", slides: "pptx", email: "eml" } as const;
/** A PDF goes with what was written in its fields. A photo goes as it is: nothing is ever written on one. */
const formatOf = ({ content }: CanvasDoc): ExportFormat | null =>
  content.kind !== "source" ? FORMAT_OF[content.kind] : content.mime === "application/pdf" ? "pdf" : null;

export async function uploadDoc(run: Run): Promise<void> {
  const { live, locale, doc } = run;
  if (!doc) return live.note(SAY.noDocUpload(locale));
  live.about(doc.id);
  const connector = connectorFor(run, "upload_file");
  if (!connector) return live.note(SAY.uploadOff(locale));
  const format = formatOf(doc);
  const source = format ? null : run.deps.docs.source(doc.id);
  const file = format ? await orStop(run.signal, run.deps.docs.download(doc.id, format, false)) : { bytes: source!.bytes, mime: source!.mime, fileName: doc.title, warnings: [] };
  const name = file.fileName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").trim().slice(0, 200);
  for (const warning of file.warnings) live.note(warning[locale]);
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
