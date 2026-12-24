import { newId, type Attachment } from "@cocoon/shared";
import { client } from "../../../client/store.js";
import { ClientError } from "../../../client/types.js";
import { composerWords } from "../../../i18n/composer.js";
import { changeDraft, readDraft, sameAttachment } from "./drafts.js";

/** Adds what is already known to the gateway, once. */
export function attach(key: string, attachment: Attachment): void {
  if (readDraft(key).items.some((item) => item.attachment && sameAttachment(item.attachment, attachment))) return;
  changeDraft(key, (draft) => ({ items: [...draft.items, { key: newId("a"), name: attachment.name, attachment }] }));
}

export function detach(key: string, itemKey: string): void {
  changeDraft(key, (draft) => ({ items: draft.items.filter((item) => item.key !== itemKey) }));
}

function patchItem(key: string, itemKey: string, values: Partial<ReturnType<typeof readDraft>["items"][number]>): void {
  changeDraft(key, (draft) => ({ items: draft.items.map((item) => (item.key === itemKey ? { ...item, ...values } : item)) }));
}

async function carry(key: string, itemKey: string, file: File): Promise<boolean> {
  patchItem(key, itemKey, { part: 0, error: undefined });
  try {
    const { uploadId, name } = await client().upload(file, (part) => patchItem(key, itemKey, { part }));
    patchItem(key, itemKey, { part: undefined, file: undefined, name, attachment: { kind: "upload", uploadId, name } });
    return true;
  } catch (error) {
    const words = error instanceof ClientError ? error.words : { en: composerWords.en.fileUnread, fr: composerWords.fr.fileUnread };
    patchItem(key, itemKey, { part: undefined, error: words });
    return false;
  }
}

/** The images that came from the clipboard, until they are in the draft. */
const PASTED = new WeakSet<File>();

/** The files are uploaded side by side; each says its own progress and its own failure. */
export function uploadFiles(key: string, files: File[], onAttached: (name: string) => void): void {
  for (const file of files) {
    const itemKey = newId("a");
    changeDraft(key, (draft) => ({ items: [...draft.items, { key: itemKey, name: file.name, part: 0, file, pasted: PASTED.has(file) || undefined }] }));
    void carry(key, itemKey, file).then((done) => done && onAttached(file.name));
  }
}

export function retryUpload(key: string, itemKey: string): void {
  const file = readDraft(key).items.find((item) => item.key === itemKey)?.file;
  if (file) void carry(key, itemKey, file);
}

/** What was dropped: its files, and the names of folders, which a page cannot read whole. */
export function dropped(data: DataTransfer): { files: File[]; folders: string[] } {
  const folders = Array.from(data.items ?? [])
    .map((item) => (item.kind === "file" ? item.webkitGetAsEntry?.() : null))
    .filter((entry) => entry?.isDirectory)
    .map((entry) => entry!.name);
  return { files: Array.from(data.files).filter((file) => !folders.includes(file.name)), folders };
}

export function refuseFolder(key: string, name: string): void {
  const error = { en: composerWords.en.folderDropped, fr: composerWords.fr.folderDropped };
  changeDraft(key, (draft) => ({ items: [...draft.items, { key: newId("a"), name, error }] }));
}

/** An image of the clipboard is always « image.png »: it gets a name one can tell from the next. */
export function pastedFiles(data: DataTransfer, nameOf: (n: number) => string, already: number): File[] {
  // Word and Excel put a picture of the words beside the words: the words win.
  if (data.getData("text/plain").trim()) return [];
  let n = already;
  return Array.from(data.files).map((file) => {
    if (!/^image\.\w+$/.test(file.name)) return file;
    n += 1;
    const named = new File([file], `${nameOf(n)}.${file.name.split(".").pop()}`, { type: file.type });
    PASTED.add(named);
    return named;
  });
}

export const baseName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
