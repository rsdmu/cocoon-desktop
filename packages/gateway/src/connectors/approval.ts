import { createHash } from "node:crypto";
import type { Approval, ConnectorId } from "@cocoon/shared";
import { fail, type ActionName, type OutFile, type OutMail } from "./types.js";

/** The limit of the simple upload of Google and of the attachments of Microsoft. */
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_ATTACHED_BYTES = 3 * 1024 * 1024;
const MAX_PEOPLE = 50;
const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

export type Outgoing = { action: "send_email"; mail: OutMail } | { action: "upload_file"; file: OutFile };

const invalid = (en: string, fr: string) => fail("bad_request", en, fr);
const hasControls = (value: string): boolean => /[\u0000-\u001f\u007f\u2028\u2029]/.test(value);

function onlyKeys(payload: Record<string, unknown>, keys: string[]): void {
  if (Object.keys(payload).some((key) => !keys.includes(key))) {
    throw invalid("This request holds something Cocoon does not know.", "Cette demande contient un élément que Cocoon ne connaît pas.");
  }
}

function people(value: unknown): string[] {
  if (value === undefined || value === null || value === "") return [];
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,;]/) : [null];
  const addresses = list.map((one) => (typeof one === "string" ? one.trim() : "")).filter((one, index) => one !== "" || typeof list[index] !== "string");
  if (addresses.length > MAX_PEOPLE || addresses.some((one) => one.length > 254 || !ADDRESS.test(one))) {
    throw invalid("An email address is not valid.", "Une adresse courriel n’est pas valide.");
  }
  return [...new Set(addresses)];
}

function file(value: unknown): OutFile {
  const given = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  onlyKeys(given, ["name", "mimeType", "contentBase64"]);
  const { name, contentBase64 } = given;
  const mimeType = given.mimeType ?? "application/octet-stream";
  const nameOk = typeof name === "string" && name.trim() === name && name !== "" && name.length <= 200 && !hasControls(name) && !/[\\/:*?"<>|]/.test(name) && !/^\.+$/.test(name);
  if (!nameOk || typeof mimeType !== "string" || !/^[a-z0-9.+-]{1,60}\/[a-z0-9.+-]{1,100}$/i.test(mimeType)) {
    throw invalid("The name or the type of the file is not valid.", "Le nom ou le type du fichier n’est pas valide.");
  }
  const bytes = typeof contentBase64 === "string" ? Buffer.from(contentBase64, "base64") : null;
  if (!bytes || bytes.toString("base64").replace(/=+$/, "") !== (contentBase64 as string).replace(/=+$/, "")) {
    throw invalid("The file could not be read.", "Le fichier n’a pas pu être lu.");
  }
  return { name, mimeType, bytes };
}

function checkSize(files: OutFile[], max: number): void {
  if (files.reduce((sum, one) => sum + one.bytes.length, 0) > max) {
    const mb = max / 1024 / 1024;
    throw fail("too_large", `The file is too large to send from here: ${mb} MB at most.`, `Le fichier est trop lourd pour partir d’ici : ${mb}\u00a0Mo au plus.`);
  }
}

export function parsePayload(action: ActionName, payload: Record<string, unknown>): Outgoing {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw invalid("There is nothing to send.", "Il n’y a rien à envoyer.");
  if (action === "upload_file") {
    const one = file(payload);
    checkSize([one], MAX_UPLOAD_BYTES);
    return { action, file: one };
  }
  if (action !== "send_email") throw invalid("Cocoon cannot do this.", "Cocoon ne peut pas faire cela.");
  onlyKeys(payload, ["to", "cc", "bcc", "subject", "body", "attachments"]);
  const { subject = "", body, attachments = [] } = payload;
  const to = people(payload.to);
  if (to.length === 0) throw invalid("The email has no recipient.", "Le courriel n’a pas de destinataire.");
  if (typeof subject !== "string" || subject.length > 500 || hasControls(subject)) throw invalid("The subject is not valid.", "L’objet n’est pas valide.");
  if (typeof body !== "string" || body.length > 500_000) throw invalid("The message is not valid.", "Le message n’est pas valide.");
  if (!Array.isArray(attachments) || attachments.length > 20) throw invalid("The attachments are not valid.", "Les pièces jointes ne sont pas valides.");
  const files = attachments.map(file);
  checkSize(files, MAX_ATTACHED_BYTES);
  return { action, mail: { to, cc: people(payload.cc), bcc: people(payload.bcc), subject, body, attachments: files } };
}

const fingerprint = (one: OutFile): string => createHash("sha256").update(one.bytes).digest("hex");
const LABELS = {
  to: { en: "To", fr: "À" },
  cc: { en: "Cc", fr: "Cc" },
  bcc: { en: "Bcc", fr: "Cci" },
  subject: { en: "Subject", fr: "Objet" },
  body: { en: "Message", fr: "Message" },
  file: { en: "File", fr: "Fichier" },
  attachment: { en: "Attachment", fr: "Pièce jointe" },
  fingerprint: { en: "File fingerprint", fr: "Empreinte du fichier" },
};

/** The lines to show in the approval. `matches` accepts what this makes, so both never drift apart. */
export function approvalFacts(action: ActionName, payload: Record<string, unknown>): Approval["facts"] {
  const out = parsePayload(action, payload);
  if (out.action === "upload_file") {
    return [
      { label: LABELS.file, value: out.file.name },
      { label: LABELS.fingerprint, value: fingerprint(out.file) },
    ];
  }
  const { mail } = out;
  const facts: Approval["facts"] = [{ label: LABELS.to, value: mail.to.join(", ") }];
  if (mail.cc.length) facts.push({ label: LABELS.cc, value: mail.cc.join(", ") });
  if (mail.bcc.length) facts.push({ label: LABELS.bcc, value: mail.bcc.join(", ") });
  facts.push({ label: LABELS.subject, value: mail.subject }, { label: LABELS.body, value: mail.body });
  for (const one of mail.attachments) {
    facts.push({ label: LABELS.attachment, value: one.name }, { label: LABELS.fingerprint, value: fingerprint(one) });
  }
  return facts;
}

const plain = (value: string): string => value.replace(/\r\n?/g, "\n").trim();
const sameList = (a: string[], b: string[]): boolean => a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");

/** What the person read must be all of what leaves, and nothing else. */
function matches(approval: Approval, out: Outgoing): boolean {
  const shown = (...labels: string[]): string[] =>
    approval.facts.filter((fact) => labels.includes(fact.label.en.trim().toLowerCase())).map((fact) => fact.value);
  const addresses = (values: string[]): string[] =>
    values.flatMap((value) => value.split(/[,;\n]/)).map((value) => value.trim().toLowerCase()).filter(Boolean);
  const lower = (values: string[]): string[] => values.map((value) => value.toLowerCase());
  const files = out.action === "upload_file" ? [out.file] : out.mail.attachments;
  const names = shown("file", "file name", "name", "attachment", "attachments").map(plain);
  if (!sameList(names, files.map((one) => one.name)) || !sameList(shown("file fingerprint").map(plain), files.map(fingerprint))) return false;
  if (out.action === "upload_file") return true;

  const { mail } = out;
  const message = shown("message", "body");
  return (
    sameList(addresses(shown("to", "recipient", "recipients")), lower(mail.to)) &&
    sameList(addresses(shown("cc")), lower(mail.cc)) &&
    sameList(addresses(shown("bcc")), lower(mail.bcc)) &&
    plain(shown("subject").join("\n")) === plain(mail.subject) &&
    plain(message.length ? message.join("\n") : approval.payloadPreview) === plain(mail.body)
  );
}

export function checkApproval(approval: Approval | null, used: boolean, connectorId: ConnectorId, out: Outgoing): void {
  if (!approval || approval.status !== "approved" || used) {
    throw fail(
      "not_allowed",
      "Nothing was sent: this needs a new yes from you.",
      "Rien n’a été envoyé : il faut un nouvel accord de votre part.",
    );
  }
  if (approval.connectorId !== connectorId || approval.actionType !== out.action || !matches(approval, out)) {
    throw fail(
      "not_allowed",
      "Nothing was sent: this is not what you approved.",
      "Rien n’a été envoyé : ce n’est pas ce que vous avez approuvé.",
    );
  }
}
