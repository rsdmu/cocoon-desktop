import { randomBytes } from "node:crypto";
import type { ConnectorItem } from "@cocoon/shared";
import { parseJson, records, text } from "../http.js";
import { isPlainText } from "../text.js";
import { MAX_TEXT_BYTES, safeId, unreadable, type Call, type OutFile, type Reading, type Source } from "../types.js";
import type { GoogleEndpoints } from "./endpoints.js";

/** Google's own documents come out as words; the others keep their format. */
const EXPORTS: Record<string, string> = {
  "application/vnd.google-apps.document": "text/plain",
  "application/vnd.google-apps.spreadsheet": "text/csv",
  "application/vnd.google-apps.presentation": "text/plain",
};

const query = (values: Record<string, string>): string => new URLSearchParams(values).toString();

export function googleDrive(at: GoogleEndpoints): Source {
  return {
    async search(call: Call, words: string, limit: number): Promise<ConnectorItem[]> {
      const quoted = words.replace(/[\\']/g, "\\$&");
      const q = ["trashed = false", "mimeType != 'application/vnd.google-apps.folder'"];
      if (words) q.push(`(name contains '${quoted}' or fullText contains '${quoted}')`);
      const found = parseJson(
        await call(
          `${at.drive}/files?${query({
            q: q.join(" and "),
            pageSize: String(limit),
            fields: "files(id,name,modifiedTime,owners(displayName))",
            // Google refuses an order together with a search in the words.
            ...(words ? {} : { orderBy: "modifiedTime desc" }),
          })}`,
        ),
      );
      return records(found.files).map((one) => ({
        id: `file:${text(one.id)}`,
        connectorId: "google_workspace",
        kind: "file",
        title: text(one.name),
        subtitle: text(records(one.owners)[0]?.displayName) || "Google Drive",
        date: text(one.modifiedTime) || undefined,
      }));
    },

    async read(call: Call, id: string): Promise<Reading> {
      const url = `${at.drive}/files/${safeId(id)}`;
      const file = parseJson(await call(`${url}?fields=name,mimeType,modifiedTime`));
      const [name, mimeType] = [text(file.name), text(file.mimeType)];
      const exported = EXPORTS[mimeType];
      if (!exported && !isPlainText(mimeType, name)) throw unreadable(name);
      const reply = await call(exported ? `${url}/export?${query({ mimeType: exported })}` : `${url}?alt=media`, { maxBytes: MAX_TEXT_BYTES + 1 });
      const note = exported === "text/csv" ? "[First sheet only / première feuille seulement]\n" : "";
      return { title: name, location: `Google Drive, ${text(file.modifiedTime).slice(0, 10)}`, text: note + reply.bytes.toString("utf8").replace(/^\ufeff/, "") };
    },
  };
}

export async function addToDrive(at: GoogleEndpoints, call: Call, file: OutFile): Promise<void> {
  const boundary = `cocoon-${randomBytes(18).toString("hex")}`;
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: file.name })}\r\n--${boundary}\r\nContent-Type: ${file.mimeType}\r\n\r\n`;
  await call(`${at.upload}/files?uploadType=multipart&fields=id`, {
    method: "POST",
    headers: { "content-type": `multipart/related; boundary=${boundary}` },
    body: Buffer.concat([Buffer.from(head), file.bytes, Buffer.from(`\r\n--${boundary}--\r\n`)]),
  });
}
