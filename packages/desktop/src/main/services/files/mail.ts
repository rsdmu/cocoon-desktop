import crypto from "node:crypto";
import type { Images } from "@cocoon/gateway";
import type { Bilingual, Block, EmailContent } from "@cocoon/shared";
import { decode, readText, writeText } from "./plain.js";
import { esc, htmlBlocks } from "./page.js";
import { warn } from "./words.js";
import { unescapeXml } from "./xml.js";

/** Email files (RFC 5322 and MIME), both ways. */
interface Part {
  headers: Map<string, string>;
  body: string;
}

/** Bytes are read one to one; each part then says its own letters. */
const latin = (bytes: Buffer): string => bytes.toString("latin1");

function split(source: string): Part {
  const at = /\r?\n\r?\n/.exec(source);
  const head = at ? source.slice(0, at.index) : source;
  const headers = new Map<string, string>();
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const m = /^([!-9;-~]+)\s*:\s*(.*)$/.exec(line);
    if (m && !headers.has(m[1].toLowerCase())) headers.set(m[1].toLowerCase(), m[2].trim());
  }
  return { headers, body: at ? source.slice(at.index + at[0].length) : "" };
}

function letters(bytes: Buffer, charset: string | undefined): string {
  try {
    if (charset && !/^us-ascii$/i.test(charset)) return new TextDecoder(charset).decode(bytes);
  } catch {
    // An unknown name of charset: guess below.
  }
  return decode(bytes).text;
}

const quotedPrintable = (text: string): Buffer =>
  Buffer.from(text.replace(/(?<![ \t])[ \t]+(?=\r?\n|$)/g, "").replace(/=\r?\n/g, "").replace(/=([\dA-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16))), "latin1");

function header(raw: string | undefined): string {
  if (!raw) return "";
  const joined = raw.replace(/(\?=)\s+(?==\?)/g, "$1");
  const words = joined.replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_, charset: string, kind: string, text: string) =>
    letters(kind.toLowerCase() === "b" ? Buffer.from(text, "base64") : quotedPrintable(text.replace(/_/g, "=20")), charset),
  );
  // Without encoded words, the header may hold raw UTF-8.
  return words === raw ? decode(Buffer.from(raw, "latin1")).text : words;
}

const parameter = (value: string | undefined, name: string): string | undefined => {
  const m = new RegExp(`;\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, "i").exec(value ?? "");
  return m ? m[1] ?? m[2] : undefined;
};

/** Without what stands from each `open` to its `close`. One that never closes stays, and is looked for once. */
function without(html: string, open: string, close: string): string {
  const [opens, closes] = [new RegExp(open, "gi"), new RegExp(close, "gi")];
  let out = "";
  let at = 0;
  for (let from = opens.exec(html); from; from = opens.exec(html)) {
    closes.lastIndex = opens.lastIndex;
    if (!closes.exec(html)) break;
    out += html.slice(at, from.index);
    at = opens.lastIndex = closes.lastIndex;
  }
  return out + html.slice(at);
}

const plainFromHtml = (html: string): string =>
  unescapeXml(
    without(["script", "style", "head", "title"].reduce((rest, tag) => without(rest, `<${tag}\\b`, `</${tag}>`), html), "<!--", "-->")
      .replace(/\s+/g, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li\b[^<>]*>/gi, "\n• ")
      .replace(/<\/(p|div|h[1-6]|table|ul|ol|blockquote)>/gi, "\n\n")
      .replace(/<\/tr>/gi, "\n")
      .replace(/<\/t[dh]>/gi, "\t")
      .replace(/<[^<>]*>/g, "")
      .replace(/&nbsp;/g, "\u00a0"),
  ).replace(/(?<![ \t])[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

interface Found {
  plain: string[];
  html: string[];
  names: string[];
}

function walk(part: Part, found: Found, depth = 0): void {
  const type = part.headers.get("content-type") ?? "text/plain";
  const boundary = parameter(type, "boundary");
  if (/^multipart\//i.test(type) && boundary && depth < 10) {
    const pieces = `\n${part.body}`.split(new RegExp(`\\r?\\n--${boundary.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:--)?[ \\t]*(?=\\r?\\n|$)`));
    for (const piece of pieces.slice(1)) if (piece.trim()) walk(split(piece.replace(/^\r?\n/, "")), found, depth + 1);
    return;
  }
  const disposition = part.headers.get("content-disposition");
  const name = parameter(disposition, "filename") ?? parameter(type, "name");
  if (/^attachment/i.test(disposition ?? "") || !/^text\/(plain|html)/i.test(type)) {
    if (name || /^attachment|^message\//i.test(`${disposition ?? ""}${type}`)) found.names.push(header(name) || type.split(";")[0]);
    return;
  }
  const encoding = (part.headers.get("content-transfer-encoding") ?? "").toLowerCase();
  const bytes = encoding === "base64" ? Buffer.from(part.body, "base64")
    : encoding === "quoted-printable" ? quotedPrintable(part.body)
    : Buffer.from(part.body, "latin1");
  const text = letters(bytes, parameter(type, "charset")).replace(/\r\n?/g, "\n").trim();
  if (text) (/^text\/html/i.test(type) ? found.html : found.plain).push(text);
}

/** « "Martin, Claire" <c@x.org>, b@x.org » → each address. */
const addresses = (value: string): string[] =>
  (value.match(/(?:"(?:\\.|[^"\\])*"|<[^>]*>|[^,;"<])+/g) ?? []).map((a) => a.trim()).filter((a) => a.includes("@"));

interface Mail {
  from: string;
  to: string[];
  cc: string[];
  subject: string;
  date: string;
  text: string;
  draft: boolean;
  warnings: Bilingual[];
}

function readMail(bytes: Buffer): Mail {
  const top = split(latin(bytes).replace(/^\u00ef\u00bb\u00bf/, "").replace(/^From .*\r?\n/, ""));
  const found: Found = { plain: [], html: [], names: [] };
  walk(top, found);
  const h = (name: string) => header(top.headers.get(name));
  const warnings: Bilingual[] = [];
  if (!found.plain.length && found.html.length) warnings.push(warn.htmlMail);
  if (found.names.length) warnings.push(warn.attachments(found.names.join(", ")));
  return {
    from: h("reply-to") || h("from"),
    to: addresses(h("to")),
    cc: addresses(h("cc")),
    subject: h("subject"),
    date: h("date"),
    text: (found.plain.length ? found.plain : found.html.map(plainFromHtml)).join("\n\n"),
    draft: h("x-unsent") === "1",
    warnings,
  };
}

/** A received message opens as an answer to write; a draft opens as itself. */
export function openMail(bytes: Buffer, key: string): { email: EmailContent; warnings: Bilingual[] } {
  const mail = readMail(bytes);
  if (mail.draft) {
    return { email: { to: mail.to, cc: mail.cc, subject: mail.subject, blocks: readText(mail.text, key) }, warnings: mail.warnings };
  }
  const date = new Date(mail.date);
  return {
    email: {
      to: addresses(mail.from),
      cc: [],
      subject: /^(re|r[ée]p?)\s*:/i.test(mail.subject) ? mail.subject : `Re: ${mail.subject}`.trim(),
      blocks: [],
      replyTo: {
        from: mail.from,
        subject: mail.subject,
        date: Number.isNaN(date.getTime()) ? mail.date : date.toISOString(),
        text: mail.text,
      },
    },
    warnings: mail.warnings,
  };
}

const ascii = (text: string): boolean => /^[\x20-\x7e]*$/.test(text);
/** A line break in a header would let a title add a header of its own. */
const oneLine = (text: string): string => text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();

/** Encoded words of at most 75 characters, never cut inside a letter (RFC 2047). */
function encoded(value: string): string {
  const text = oneLine(value);
  if (ascii(text) && text.length < 900) return text;
  const words: string[] = [];
  let piece = "";
  for (const char of text) {
    if (Buffer.byteLength(piece + char) > 42) {
      words.push(piece);
      piece = "";
    }
    piece += char;
  }
  if (piece) words.push(piece);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString("base64")}?=`).join("\r\n ");
}

function address(value: string): string {
  const text = oneLine(value);
  const m = /^(.*?)\s*<([^<>\s]+)>$/.exec(text);
  if (!m) return text;
  const name = m[1].replace(/^"|"$/g, "").replace(/\\(.)/g, "$1");
  if (!name) return m[2];
  return `${ascii(name) ? `"${name.replace(/(["\\])/g, "\\$1")}"` : encoded(name)} <${m[2]}>`;
}

const wrap64 = (bytes: Buffer): string => bytes.toString("base64").replace(/.{76}(?=.)/g, "$&\r\n");

/** An unsent message: Outlook and Mail open it ready to send. Its pictures travel beside the words, as mail programs want them. */
export function writeMail(email: EmailContent, locale: "en" | "fr", images: Images): Buffer {
  const reply = email.replyTo;
  const said = reply
    ? locale === "fr" ? `Le ${reply.date}, ${reply.from} a écrit :` : `On ${reply.date}, ${reply.from} wrote:`
    : "";
  const body = (email.blocks as Block[]).length ? writeText(email.blocks).trimEnd() : "";
  const text = [body, ...(reply ? [said, reply.text.split("\n").map((l) => `> ${l}`).join("\n")] : [])].join("\n\n");
  const mark = crypto.randomUUID();
  const pictures = new Map<string, { id: string; mime: string; bytes: Buffer }>();
  const beside: Parameters<typeof htmlBlocks>[2] = (file, assetId) => {
    const picture = pictures.get(assetId) ?? { id: `${pictures.size + 1}.${mark}@cocoon`, ...file };
    pictures.set(assetId, picture);
    return `cid:${picture.id}`;
  };
  const html =
    `<!DOCTYPE html><html lang="${locale}"><head><meta charset="utf-8"></head><body>${htmlBlocks(email.blocks, images, beside)}` +
    `${reply ? `<p>${esc(said)}</p><blockquote>${esc(reply.text).replace(/\n/g, "<br>")}</blockquote>` : ""}</body></html>`;
  const words = (type: string, content: string) =>
    [`Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64", "", wrap64(Buffer.from(content.replace(/\r?\n/g, "\r\n"), "utf8"))];
  const picture = ({ id, mime, bytes }: { id: string; mime: string; bytes: Buffer }) =>
    [`Content-Type: ${mime}`, "Content-Transfer-Encoding: base64", `Content-ID: <${id}>`, "Content-Disposition: inline", "", wrap64(bytes)];
  const together = (kind: string, parts: string[][]) => {
    const boundary = `cocoon-${crypto.randomUUID()}`;
    return [`Content-Type: multipart/${kind};\r\n boundary="${boundary}"`, "", ...parts.flatMap((part) => [`--${boundary}`, ...part]), `--${boundary}--`, ""];
  };
  const page = words("text/html", html);
  const lines = [
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    ...(email.to.length ? [`To: ${email.to.map(address).join(",\r\n ")}`] : []),
    ...(email.cc.length ? [`Cc: ${email.cc.map(address).join(",\r\n ")}`] : []),
    `Subject: ${encoded(email.subject)}`,
    "X-Unsent: 1",
    "MIME-Version: 1.0",
    ...together("alternative", [words("text/plain", text), pictures.size ? together("related", [page, ...[...pictures.values()].map(picture)]) : page]),
  ];
  return Buffer.from(lines.join("\r\n"), "utf8");
}
