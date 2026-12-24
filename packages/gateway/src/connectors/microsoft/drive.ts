import type { ConnectorItem } from "@cocoon/shared";
import { parseJson, record, records, text } from "../http.js";
import { isPlainText } from "../text.js";
import { MAX_TEXT_BYTES, safeId, unreadable, type Call, type OutFile, type Source } from "../types.js";
import { query } from "./graph.js";

export function oneDrive(graph: string): Source {
  return {
    async search(call: Call, words: string, limit: number): Promise<ConnectorItem[]> {
      const quoted = encodeURIComponent(words.replace(/'/g, "''"));
      const select = { $top: String(limit), $select: "id,name,file,lastModifiedDateTime,parentReference" };
      const url = words
        ? `${graph}/me/drive/root/search(q='${quoted}')?${query(select)}`
        : `${graph}/me/drive/root/children?${query({ ...select, $orderby: "lastModifiedDateTime desc" })}`;
      return records(parseJson(await call(url)).value)
        .filter((one) => one.file !== undefined)
        .map((one) => ({
          id: `file:${text(one.id)}`,
          connectorId: "microsoft_365",
          kind: "file",
          title: text(one.name),
          subtitle: text(record(one.parentReference).name) || "OneDrive",
          date: text(one.lastModifiedDateTime) || undefined,
        }));
    },

    async read(call, id) {
      const url = `${graph}/me/drive/items/${safeId(id)}`;
      const file = parseJson(await call(`${url}?$select=name,file,lastModifiedDateTime`));
      const name = text(file.name);
      if (!isPlainText(text(record(file.file).mimeType), name)) throw unreadable(name);
      const reply = await call(`${url}/content`, { maxBytes: MAX_TEXT_BYTES + 1 });
      return { title: name, location: `OneDrive, ${text(file.lastModifiedDateTime).slice(0, 10)}`, text: reply.bytes.toString("utf8").replace(/^\ufeff/, "") };
    },
  };
}

export async function addToOneDrive(graph: string, call: Call, file: OutFile): Promise<void> {
  // A file already there with this name is never replaced.
  await call(`${graph}/me/drive/root:/${encodeURIComponent(file.name)}:/content?@microsoft.graph.conflictBehavior=rename`, {
    method: "PUT",
    headers: { "content-type": file.mimeType },
    body: file.bytes,
  });
}
