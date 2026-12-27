import path from "node:path";
import type { OpenedFile } from "@cocoon/gateway";
import { openDocx } from "./docxRead.js";
import { checkArchive } from "./docxParts.js";
import { MAX_LINES, TooLarge } from "./formats.js";
import { openMail } from "./mail.js";
import { decode, readCsv, readMarkdown, readText } from "./plain.js";
import { warn } from "./words.js";

export type Read = Pick<OpenedFile, "content" | "warnings" | "assets" | "halves">;

/** The files that are read here, without Python. `key` names the file: the same one always gives the same ids. */
export function read(name: string, bytes: Buffer, key: string): Read {
  const ext = path.extname(name).toLowerCase();
  if (ext === ".docx") {
    checkArchive(bytes);
    return openDocx(bytes, key);
  }
  if (ext === ".eml") {
    const { email, warnings } = openMail(bytes, key);
    return { content: { kind: "email", email }, warnings };
  }
  const { text, guessed } = decode(bytes);
  const warnings = guessed ? [warn.encoding] : [];
  if (ext === ".csv") return { content: { kind: "sheet", sheets: [readCsv(text, path.basename(name, path.extname(name)).slice(0, 31), key)] }, warnings };
  if (text.split("\n", MAX_LINES + 1).length > MAX_LINES) throw new TooLarge();
  return { content: { kind: "text", blocks: ext === ".txt" ? readText(text, key) : readMarkdown(text, key) }, warnings };
}
