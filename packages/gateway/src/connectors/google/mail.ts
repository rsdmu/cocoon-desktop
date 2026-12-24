import type { ConnectorItem } from "@cocoon/shared";
import { htmlToText } from "../html.js";
import { parseJson, record, records, text } from "../http.js";
import { buildMime, tidy } from "../text.js";
import { safeId, type Call, type OutMail, type Source } from "../types.js";
import type { GoogleEndpoints } from "./endpoints.js";

const header = (message: Record<string, unknown>, name: string): string =>
  text(records(record(message.payload).headers).find((one) => text(one.name).toLowerCase() === name)?.value);

const mailDate = (message: Record<string, unknown>): string | undefined => {
  const at = Number(message.internalDate);
  return at > 0 ? new Date(at).toISOString() : undefined;
};

function mailWords(payload: Record<string, unknown>): { text: string; files: string[] } {
  const plain: string[] = [];
  const html: string[] = [];
  const files: string[] = [];
  const walk = (part: Record<string, unknown>, depth: number): void => {
    const name = text(part.filename);
    const data = text(record(part.body).data);
    if (name) files.push(name);
    else if (data && part.mimeType === "text/plain") plain.push(Buffer.from(data, "base64url").toString("utf8"));
    else if (data && part.mimeType === "text/html") html.push(Buffer.from(data, "base64url").toString("utf8"));
    if (depth < 20) for (const child of records(part.parts)) walk(child, depth + 1);
  };
  walk(payload, 0);
  return { text: plain.length ? tidy(plain.join("\n")) : htmlToText(html.join("\n")).text, files };
}

export function googleMail(at: GoogleEndpoints): Source {
  const messages = `${at.gmail}/users/me/messages`;
  return {
    async search(call: Call, words: string, limit: number): Promise<ConnectorItem[]> {
      const found = parseJson(await call(`${messages}?${new URLSearchParams({ maxResults: String(limit), ...(words ? { q: words } : {}) })}`));
      const details = "format=metadata&metadataHeaders=Subject&metadataHeaders=From";
      return Promise.all(
        records(found.messages).slice(0, limit).map(async (one): Promise<ConnectorItem> => {
          const message = parseJson(await call(`${messages}/${safeId(text(one.id))}?${details}`));
          return { id: `email:${text(one.id)}`, connectorId: "google_workspace", kind: "email", title: header(message, "subject") || "—", subtitle: header(message, "from"), date: mailDate(message) };
        }),
      );
    },

    async read(call, id) {
      const message = parseJson(await call(`${messages}/${safeId(id)}?format=full`));
      const words = mailWords(record(message.payload));
      const [subject, from] = [header(message, "subject"), header(message, "from")];
      const lines = [`From: ${from}`, `To: ${header(message, "to")}`, `Date: ${header(message, "date")}`, `Subject: ${subject}`];
      if (words.files.length) lines.push(`Attachments, not read / pièces jointes, non lues : ${words.files.join(", ")}`);
      return { title: subject || "—", location: `${from}, ${(mailDate(message) ?? "").slice(0, 10)}`, text: `${lines.join("\n")}\n\n${words.text}` };
    },
  };
}

export async function sendGoogleMail(at: GoogleEndpoints, call: Call, mail: OutMail): Promise<void> {
  await call(`${at.gmail}/users/me/messages/send`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ raw: Buffer.from(buildMime(mail)).toString("base64url") }),
  });
}
