import { useCallback, useRef, useState } from "react";
import type { DocKind, Example, LocaleCode } from "@cocoon/shared";
import { toastError } from "../../client/say.js";
import { actions, client, useLocale, useStore } from "../../client/store.js";
import { go } from "../areas.js";
import { changeDraft, clearDraft, draftKey, readDraft } from "../chat/composer/drafts.js";

type Source = Parameters<ReturnType<typeof client>["openDoc"]>[1];

/** What the opener of the gateway reads. */
const OPENABLE = ".docx,.xlsx,.xlsm,.pptx,.csv,.txt,.md,.eml,.pdf,.png,.jpg,.jpeg,.tif,.tiff,.webp";

/** What was already written on home is about what one opens: it goes along. */
function takeWords(sessionId: string): void {
  const home = draftKey(null);
  const { text, items, command } = readDraft(home);
  if (!text && !items.length && !command) return;
  changeDraft(sessionId, () => ({ text, items, command }));
  clearDraft(home);
}

/** A new conversation that begins with a document. One that could not open leaves nothing behind. */
async function begin(source: Source): Promise<{ sessionId: string; docId: string }> {
  const session = await client().createSession();
  try {
    const doc = await client().openDoc(session.id, source);
    if (!("exampleId" in source)) takeWords(session.id);
    return { sessionId: session.id, docId: doc.id };
  } catch (error) {
    await client().deleteSession(session.id).catch(() => undefined);
    throw error;
  }
}

/** Null: the person closed the picker. */
function chooseInBrowser(): Promise<File | null> {
  return new Promise((settle) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = OPENABLE;
    input.addEventListener("change", () => settle(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => settle(null));
    input.click();
  });
}

async function chosenSource(nativePicker: boolean): Promise<Source | null> {
  if (nativePicker) {
    const { picked } = await client().pick("file");
    return picked[0] ? { path: picked[0] } : null;
  }
  const file = await chooseInBrowser();
  return file ? { uploadId: (await client().upload(file)).uploadId } : null;
}

/** With the assistant there, the example shows it at work; without, its words wait in the composer. */
async function playExample(example: Example, locale: LocaleCode, ready: boolean): Promise<string> {
  const { sessionId, docId } = await begin({ exampleId: example.id });
  const text = example.prompt[locale];
  const wait = () => changeDraft(sessionId, () => ({ text }));
  if (!ready) wait();
  // A refusal is told by the store; the words stay, to send again.
  else await actions.send(sessionId, { text, shortcut: example.shortcut, docId }).catch(wait);
  return sessionId;
}

/**
 * The ways into the work from home. `busy` names the one on its way; the others wait for it.
 * Each answers true when the work is open.
 */
export function useStartWork() {
  const locale = useLocale();
  // A browser would open a picker in another window than its own.
  const nativePicker = useStore((s) => Boolean(s.app?.host.nativePicker && s.app.me.kind === "desktop"));
  const ready = useStore((s) => s.app?.model.ready ?? false);
  const [busy, setBusy] = useState<string | null>(null);
  const going = useRef(false);

  const run = useCallback(async (id: string, act: () => Promise<string | null>): Promise<boolean> => {
    if (going.current) return false;
    going.current = true;
    setBusy(id);
    try {
      const sessionId = await act();
      if (sessionId) go({ page: "session", sessionId });
      return sessionId !== null;
    } catch (error) {
      toastError(error);
      return false;
    } finally {
      going.current = false;
      setBusy(null);
    }
  }, []);

  const startBlank = (kind: DocKind) => run(kind, async () => (await begin({ kind })).sessionId);
  const openFile = (id = "open") =>
    run(id, async () => {
      const source = await chosenSource(nativePicker);
      return source && (await begin(source)).sessionId;
    });
  const tryExample = (example: Example) => run(example.id, () => playExample(example, locale, ready));

  return { busy, startBlank, openFile, tryExample };
}
