import type { ConnectorItem } from "@cocoon/shared";
import { parseJson, records, text } from "../http.js";
import { safeId, type Call, type OutMail, type Source } from "../types.js";
import { bodyWords, person, query } from "./graph.js";

export function outlookMail(graph: string): Source {
  return {
    async search(call: Call, words: string, limit: number): Promise<ConnectorItem[]> {
      const search = words.replace(/["\\]/g, " ").trim();
      const found = parseJson(
        await call(
          `${graph}/me/messages?${query({
            $top: String(limit),
            $select: "id,subject,from,receivedDateTime",
            // Graph refuses an order together with a search.
            ...(search ? { $search: `"${search}"` } : { $orderby: "receivedDateTime desc" }),
          })}`,
        ),
      );
      return records(found.value).map((one) => ({
        id: `email:${text(one.id)}`,
        connectorId: "microsoft_365",
        kind: "email",
        title: text(one.subject) || "—",
        subtitle: person(one.from),
        date: text(one.receivedDateTime) || undefined,
      }));
    },

    async read(call, id) {
      const mail = parseJson(
        await call(`${graph}/me/messages/${safeId(id)}?$select=subject,from,toRecipients,receivedDateTime,body,hasAttachments`, {
          headers: { prefer: 'outlook.body-content-type="text"' },
        }),
      );
      const received = text(mail.receivedDateTime);
      const lines = [`From: ${person(mail.from)}`, `To: ${records(mail.toRecipients).map(person).join(", ")}`, `Date: ${received}`, `Subject: ${text(mail.subject)}`];
      if (mail.hasAttachments === true) lines.push("Attachments were not read / les pièces jointes n’ont pas été lues.");
      return { title: text(mail.subject) || "—", location: `${person(mail.from)}, ${received.slice(0, 10)}`, text: `${lines.join("\n")}\n\n${bodyWords(mail.body)}` };
    },
  };
}

export async function sendOutlookMail(graph: string, call: Call, mail: OutMail): Promise<void> {
  const to = (list: string[]) => list.map((address) => ({ emailAddress: { address } }));
  await call(`${graph}/me/sendMail`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        subject: mail.subject,
        body: { contentType: "Text", content: mail.body },
        toRecipients: to(mail.to),
        ccRecipients: to(mail.cc),
        bccRecipients: to(mail.bcc),
        attachments: mail.attachments.map((file) => ({
          "@odata.type": "#microsoft.graph.fileAttachment",
          name: file.name,
          contentType: file.mimeType,
          contentBytes: file.bytes.toString("base64"),
        })),
      },
      saveToSentItems: true,
    }),
  });
}
