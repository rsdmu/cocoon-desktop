import { useEffect } from "react";
import type { ChangeSet } from "@cocoon/shared";
import { EmailEditor } from "../../app/canvas/email/EmailEditor.js";
import { client, useDoc } from "../../client/store.js";
import { Toasts } from "@cocoon/kit";

const query = new URLSearchParams(location.search);
const ID = "d_reply";

/** The email alone. `&state=proposals` · `read` · `off` (no account may send). */
export default function EmailArea() {
  const doc = useDoc(ID);
  const state = query.get("state");
  useEffect(() => {
    void client().doc(ID).catch(() => undefined);
    if (state === "off") void client().disconnect("google_workspace").catch(() => undefined);
  }, [state]);
  if (doc?.content.kind !== "email") return null;
  const { email } = doc.content;
  const first = email.blocks[1];
  const set: ChangeSet = {
    id: "cs_dev", docId: ID, sessionId: "s_reply", messageId: "m", baseRevision: doc.revision, summary: "", createdAt: "",
    changes: [
      { id: "c1", op: { op: "set_email", subject: `${email.subject}, 9 h 30` }, before: email.subject, after: `${email.subject}, 9 h 30`, reason: "9 h 30", status: "pending" },
      { id: "c2", op: { op: "replace_block", blockId: first.id, block: { id: first.id, type: "paragraph", author: "cocoon", runs: [{ text: `${email.subject}.` }] } }, before: "", after: `${email.subject}.`, status: "pending" },
    ],
  };
  return (
    <div style={{ position: "fixed", inset: 0, background: "var(--ct-canvas)" }}>
      <EmailEditor doc={doc} sessionId="s_reply" changeSets={state === "proposals" ? [set] : []} readOnly={state === "read"} />
      <Toasts />
    </div>
  );
}
