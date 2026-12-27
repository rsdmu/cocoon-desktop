import { useEffect, useRef, useState } from "react";
import type { Block, CanvasDoc, ChatMessage, DocOp } from "@cocoon/shared";
import { newId } from "@cocoon/shared";
import { Button, Field } from "@cocoon/kit";
import { actions, client, useMe, useSettings } from "../../client/store.js";
import { getState } from "../../client/state.js";
import { chatWords } from "../../i18n/chat.js";
import { useT } from "../../i18n/index.js";

const textOf = (block: Block): string => ("runs" in block ? block.runs.map((run) => run.text).join("") : "");

/** The name at the end of a text that was finished before it was given. Nothing, when it is there. */
function signed({ content }: CanvasDoc, name: string): DocOp[] {
  const blocks = content.kind === "text" ? content.blocks : content.kind === "email" ? content.email.blocks : [];
  const last = blocks.at(-1);
  if (!last || blocks.slice(-4).some((block) => textOf(block).toLowerCase().includes(name.toLowerCase()))) return [];
  return [{ op: "insert_block", afterId: last.id, block: { id: newId("b"), type: "paragraph", runs: [{ text: name }], author: "user" } }];
}

async function sign(docId: string, name: string): Promise<void> {
  const doc = getState().docs[docId] ?? (await client().doc(docId));
  await actions.edit(docId, signed(doc, name), { step: true });
}

/** Asked once, in the first letter or email, while it is written: which name signs. */
export function SignName({ message }: { message: ChatMessage }) {
  const t = useT(chatWords);
  const { letterhead, nameAsked } = useSettings();
  const here = useMe().kind;
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  /** Given: the text gets it at its end from Cocoon, or from here when it was finished before. */
  const [given, setGiven] = useState<string | null>(null);
  const line = useRef<HTMLDivElement>(null);
  const { docId, status } = message;

  useEffect(() => {
    if (given === null || status === "streaming") return;
    setGiven(null);
    // The store says why when it could not.
    if (docId && status === "done") void sign(docId, given).catch(() => undefined);
  }, [given, docId, status]);

  if (nameAsked || letterhead.signature || (here !== "desktop" && here !== "browser")) return null;
  const answer = async (signature: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await actions.patchSettings({ nameAsked: true, ...(signature ? { letterhead: { name: letterhead.name, signature } } : {}) });
      if (signature) setGiven(signature);
    } catch {
      // The store said why; the question stays.
    } finally {
      setBusy(false);
    }
  };
  const own = name.trim();
  const press = () => (own ? void answer(own) : line.current?.querySelector("input")?.focus());
  return (
    <div ref={line} className="ch-sign" role="group" aria-label={t("signAs")}>
      <span aria-hidden="true">{t("signAs")}</span>
      <Field bare label={t("signAs")} value={name} onChange={setName} autoComplete="name" onEnter={press} />
      <Button kind="solid" busy={busy} onPress={press}>{t("sign")}</Button>
      <Button kind="plain" onPress={() => void answer("")}>{t("signNone")}</Button>
    </div>
  );
}
