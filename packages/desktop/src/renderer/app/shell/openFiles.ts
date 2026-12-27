import type { LocaleCode } from "@cocoon/shared";
import { ClientError } from "../../client/types.js";
import { client } from "../../client/store.js";
import { shellWords } from "../../i18n/shell.js";
import { translate } from "../../i18n/index.js";
import { toast } from "@cocoon/kit";
import { go } from "../areas.js";
import { beginSession } from "../chat/composer/begin.js";
import { takeWords } from "../chat/composer/drafts.js";
import { pathOf } from "./host.js";

/** One thing to open: its name, to say which one failed, and how. */
interface Opening { name: string; open: (sessionId: string) => Promise<unknown> }

const fromFile = (file: File): Opening => ({
  name: file.name,
  open: async (sessionId) => {
    const path = pathOf(file);
    if (path) {
      // Dropped by hand from the computer: the person allows this file, and this one only.
      await client().grantPath(path, "file");
      return client().openDoc(sessionId, { path });
    }
    const { uploadId } = await client().upload(file);
    return client().openDoc(sessionId, { uploadId });
  },
});

const fromPath = (path: string): Opening => ({
  name: path.split(/[\\/]/).pop() ?? path,
  open: (sessionId) => client().openDoc(sessionId, { path }),
});

/**
 * One after the other: the last one ends in front, and one that fails stops no other. Without a
 * conversation it begins one, which is left only if something opened in it. True when something did.
 */
async function openAll(asked: string | null, all: Opening[], locale: LocaleCode): Promise<boolean> {
  if (!all.length) return false;
  const t = translate(shellWords, locale);
  const fail = (error: unknown, words: string) => toast({ tone: "danger", text: error instanceof ClientError ? error.words[locale] : words });
  let sessionId = asked;
  if (sessionId === null) {
    try {
      sessionId = (await beginSession()).id;
    } catch (error) {
      fail(error, t("newFailed"));
      return false;
    }
  }
  let opened = false;
  for (const { name, open } of all) {
    try {
      await open(sessionId);
      opened = true;
    } catch (error) {
      fail(error, t("openFailed", { name }));
    }
  }
  if (asked === null) {
    if (opened) {
      takeWords(sessionId);
      go({ page: "session", sessionId });
    } else await client().deleteSession(sessionId).catch(() => undefined);
  }
  return opened;
}

export const openFiles = (sessionId: string | null, files: File[], locale: LocaleCode): Promise<boolean> =>
  openAll(sessionId, files.map(fromFile), locale);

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

/** « Open a file » from the keyboard, the menu or a page. */
export async function pickAndOpen(sessionId: string | null, nativePicker: boolean, locale: LocaleCode): Promise<boolean> {
  if (!nativePicker) return openFiles(sessionId, await choose(), locale);
  try {
    const { picked } = await client().pick("file");
    return await openAll(sessionId, picked.map(fromPath), locale);
  } catch (error) {
    toast({ tone: "danger", text: error instanceof ClientError ? error.words[locale] : translate(shellWords, locale)("newFailed") });
    return false;
  }
}
