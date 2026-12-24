import { randomBytes } from "node:crypto";
import { MAX_TEXT_BYTES, type OutMail } from "./types.js";

export function tidy(value: string): string {
  const lines = value.replace(/\r\n?/g, "\n").split("\n").map((line) => line.trimEnd());
  return lines.filter((line, index) => line !== "" || lines[index - 1] !== "").join("\n").trim();
}

/** Cuts on a whole character, and says so. */
export function capText(value: string, already = false): string {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length <= MAX_TEXT_BYTES && !already) return value;
  let end = Math.min(bytes.length, MAX_TEXT_BYTES);
  while (end > 0 && end < bytes.length && (bytes[end] & 0xc0) === 0x80) end -= 1;
  return `${bytes.subarray(0, end).toString("utf8")}\n[… cut here: only the first 200 KB were read / coupé ici : seuls les 200 premiers Ko ont été lus]`;
}

/** RFC 2047, in pieces of at most 75 characters. */
function encodeWord(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value) && value.length < 900 && !value.includes("=?")) return value;
  const pieces: string[] = [];
  let piece = "";
  for (const char of value) {
    if (Buffer.byteLength(piece + char) > 45) {
      pieces.push(piece);
      piece = "";
    }
    piece += char;
  }
  pieces.push(piece);
  return pieces.map((part) => `=?UTF-8?B?${Buffer.from(part).toString("base64")}?=`).join("\r\n ");
}

const base64Lines = (bytes: Buffer): string => bytes.toString("base64").replace(/.{76}/g, "$&\r\n");

/** Every value was checked before: no line break can add a header here. */
export function buildMime(mail: OutMail): string {
  const headers = [`To: ${mail.to.join(",\r\n ")}`];
  if (mail.cc.length) headers.push(`Cc: ${mail.cc.join(",\r\n ")}`);
  if (mail.bcc.length) headers.push(`Bcc: ${mail.bcc.join(",\r\n ")}`);
  headers.push(`Subject: ${encodeWord(mail.subject)}`, "MIME-Version: 1.0");
  const words = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", base64Lines(Buffer.from(mail.body, "utf8"))];
  if (mail.attachments.length === 0) return [...headers, ...words].join("\r\n");

  const boundary = `cocoon-${randomBytes(18).toString("hex")}`;
  const parts = [words.join("\r\n")];
  for (const file of mail.attachments) {
    parts.push(
      [
        `Content-Type: ${file.mimeType}`,
        `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
        "Content-Transfer-Encoding: base64",
        "",
        base64Lines(file.bytes),
      ].join("\r\n"),
    );
  }
  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    ...parts.map((part) => `--${boundary}\r\n${part}`),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

/** Files whose words can be read as they are. */
export function isPlainText(mimeType: string, name: string): boolean {
  return /^text\/|^application\/(json|xml|csv|x-yaml)$/i.test(mimeType) || /\.(txt|md|csv|tsv|json|xml|log|yaml|yml|html?)$/i.test(name);
}
