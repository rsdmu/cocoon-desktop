import type { LocaleCode } from "@cocoon/shared";
import { ClientError } from "../../client/types.js";
import { actions, client } from "../../client/store.js";
import { shellWords } from "../../i18n/shell.js";
import { translate } from "../../i18n/index.js";
import { toast } from "@cocoon/kit";
import { go, tell } from "../areas.js";
import { pathOf } from "./host.js";

async function openOne(sessionId: string, file: File): Promise<void> {
  const path = pathOf(file);
  if (path) {
    // Dropped by hand from the computer: the person allows this file, and this one only.
    await client().grantPath(path, "file");
    await client().openDoc(sessionId, { path });
  } else {
    const { uploadId } = await client().upload(file);
    await client().openDoc(sessionId, { uploadId });
  }
}

/** One after the other: the last one dropped ends in front, and one that fails stops no other. */
export async function openFiles(sessionId: string, files: File[], locale: LocaleCode): Promise<void> {
  const t = translate(shellWords, locale);
  let opened = 0;
  for (const file of files) {
    try {
      await openOne(sessionId, file);
      opened += 1;
    } catch (error) {
      toast({ tone: "danger", text: error instanceof ClientError ? error.words[locale] : t("openFailed", { name: file.name }) });
    }
  }
  if (opened > 0) tell("side", "canvas");
}

/** The picker of the page, where the window has none of its own. */
function choose(): Promise<File[]> {
  return new Promise((done) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.onchange = () => done([...(input.files ?? [])]);
    input.oncancel = () => done([]);
    input.click();
  });
}

/** « Open a file » from the keyboard or the menu. Without a conversation, it begins one. */
export async function pickAndOpen(sessionId: string | null, nativePicker: boolean, locale: LocaleCode): Promise<void> {
  const t = translate(shellWords, locale);
  const session = async () => sessionId ?? (await actions.newSession()).id;
  try {
    if (nativePicker) {
      const { picked } = await client().pick("file");
      if (!picked.length) return;
      const id = await session();
      for (const path of picked) await client().openDoc(id, { path });
      if (!sessionId) go({ page: "session", sessionId: id });
      tell("side", "canvas");
      return;
    }
    const files = await choose();
    if (!files.length) return;
    const id = await session();
    if (!sessionId) go({ page: "session", sessionId: id });
    await openFiles(id, files, locale);
  } catch (error) {
    toast({ tone: "danger", text: error instanceof ClientError ? error.words[locale] : t("newFailed") });
  }
}
