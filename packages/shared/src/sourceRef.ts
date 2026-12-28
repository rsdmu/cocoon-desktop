/** Where a quoted passage lives, as `Citation.sourcePath` says it: a file, or something inside Cocoon. */
export type SourceRef = { kind: "file"; path: string } | { kind: "doc" | "upload" | "item"; id: string } | { kind: "conversation"; id: string; messageId: string };

export function readSourceRef(sourcePath: string): SourceRef {
  const [, conversation, messageId] = /^conversation:([\w-]+)\/([\w-]+)$/.exec(sourcePath) ?? [];
  if (conversation && messageId) return { kind: "conversation", id: conversation, messageId };
  const [, kind, id] = /^(doc|upload|google_workspace|microsoft_365|browser):(?![\\/])(.+)$/s.exec(sourcePath) ?? [];
  if (!kind || !id) return { kind: "file", path: sourcePath };
  return { kind: kind === "doc" || kind === "upload" ? kind : "item", id };
}
