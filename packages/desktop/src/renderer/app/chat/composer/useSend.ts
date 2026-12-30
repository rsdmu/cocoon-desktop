import { useState } from "react";
import type { Bilingual, Selection, SendMessageInput } from "@cocoon/shared";
import { actions } from "../../../client/store.js";
import { ClientError } from "../../../client/types.js";
import { composerWords } from "../../../i18n/composer.js";
import { beginSession } from "./begin.js";
import { changeDraft, clearDraft, draftKey, readDraft } from "./drafts.js";

const said = (error: unknown): Bilingual =>
  error instanceof ClientError ? error.words : { en: composerWords.en.refused, fr: composerWords.fr.refused };

/**
 * Sends the draft. The words leave the field only once the gateway has them; a refusal leaves
 * them there, with why. The store's `send` first waits for the edits still on their way to the
 * work, so that the answer is about what the person sees.
 */
export function useSend(sessionId: string | null, onSent: (sessionId: string) => void) {
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [refusal, setRefusal] = useState<Bilingual | null>(null);

  const send = async (selection: Selection | null) => {
    const key = draftKey(sessionId);
    const draft = readDraft(key);
    setSending(true);
    setRefusal(null);
    try {
      let id = sessionId ?? draft.madeSession;
      if (!id) {
        id = (await beginSession()).id;
        changeDraft(key, () => ({ madeSession: id }));
      }
      const attachments = draft.items.flatMap(({ attachment }) => (attachment ? [attachment] : []));
      const input: SendMessageInput = { text: draft.text.trim() };
      if (draft.typed) input.typed = true;
      if (attachments.length) input.attachments = attachments;
      if (selection) Object.assign(input, { selection, docId: selection.docId });
      if (draft.command) input.command = draft.command;
      await actions.send(id, input, { quiet: true });
      clearDraft(key);
      onSent(id);
    } catch (error) {
      // The conversation made for these words is gone: the next try makes another.
      if (!sessionId && error instanceof ClientError && error.code === "not_found") changeDraft(key, () => ({ madeSession: null }));
      setRefusal(said(error));
    } finally {
      setSending(false);
    }
  };

  const stop = async (messageId: string) => {
    setStopping(true);
    try {
      await actions.stop(messageId);
    } catch {
      // Said in a toast by the store; the button is there to try again.
    } finally {
      setStopping(false);
    }
  };

  return { sending, stopping, refusal, setRefusal, send, stop };
}
