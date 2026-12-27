import { newId, type Attachment } from "@cocoon/shared";
import { client } from "../../../client/store.js";
import { ClientError } from "../../../client/types.js";
import { composerWords } from "../../../i18n/composer.js";
import { changeDraft, holderOf, readDraft, sameAttachment, type DraftItem } from "./drafts.js";

/** Adds what is already known to the gateway, once. */
export function attach(key: string, attachment: Attachment): void {
  if (readDraft(key).items.some((item) => item.attachment && sameAttachment(item.attachment, attachment))) return;
  changeDraft(key, (draft) => ({ items: [...draft.items, { key: newId("a"), name: attachment.name, attachment }] }));
}

/** What is on its way to the gateway, to stop it when it is taken away: it would keep a place from the next one. */
const onTheWay = new Map<string, AbortController>();

export function detach(key: string, itemKey: string): void {
  changeDraft(key, (draft) => ({ items: draft.items.filter((item) => item.key !== itemKey) }));
  onTheWay.get(itemKey)?.abort();
}

export function detachAll(key: string): void {
  for (const item of readDraft(key).items) detach(key, item.key);
}

function patchItem(itemKey: string, values: Partial<DraftItem>): void {
  const key = holderOf(itemKey);
  if (key) changeDraft(key, (draft) => ({ items: draft.items.map((item) => (item.key === itemKey ? { ...item, ...values } : item)) }));
}

/** The gateway takes three files at a time and refuses the next: they leave in turn, whichever message they are for. */
const AT_ONCE = 3;
const BUSY_MS = 2000;
let leaving = 0;
const line: Array<() => void> = [];

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (leaving >= AT_ONCE) await new Promise<void>((go) => line.push(go));
  else leaving += 1;
  try {
    return await work();
  } finally {
    // The place goes straight to the next one.
    const next = line.shift();
    if (next) next();
    else leaving -= 1;
  }
}

/** Another window or a phone may hold the three places: the file waits, it did not fail. */
async function send(itemKey: string, file: File): Promise<{ uploadId: string; name: string } | null> {
  while (holderOf(itemKey)) {
    const stop = new AbortController();
    onTheWay.set(itemKey, stop);
    try {
      return await client().upload(file, (part) => patchItem(itemKey, { part }), stop.signal);
    } catch (error) {
      if (!(error instanceof ClientError && error.code === "busy")) throw error;
      await new Promise((go) => setTimeout(go, BUSY_MS));
    } finally {
      onTheWay.delete(itemKey);
    }
  }
  return null;
}

async function carry(itemKey: string, file: File): Promise<boolean> {
  patchItem(itemKey, { part: 0, error: undefined });
  try {
    const sent = await inTurn(() => send(itemKey, file));
    if (!sent) return false;
    const { uploadId, name } = sent;
    patchItem(itemKey, { part: undefined, file: undefined, name, attachment: { kind: "upload", uploadId, name } });
    return holderOf(itemKey) !== null;
  } catch (error) {
    const words = error instanceof ClientError ? error.words : { en: composerWords.en.fileUnread, fr: composerWords.fr.fileUnread };
    patchItem(itemKey, { part: undefined, error: words });
    return false;
  }
}

/** The images that came from the clipboard, until they are in the draft. */
const PASTED = new WeakSet<File>();

/** Each file says its own progress and its own failure; what was attached is told once, for all of them. */
export function uploadFiles(key: string, files: File[], onAttached: (names: string[]) => void): void {
  const added = files.map((file) => ({ key: newId("a"), name: file.name, part: 0, file, pasted: PASTED.has(file) || undefined }));
  changeDraft(key, (draft) => ({ items: [...draft.items, ...added] }));
  void Promise.all(added.map((item) => carry(item.key, item.file))).then((done) => {
    const names = added.filter((_, i) => done[i]).map((item) => item.name);
    if (names.length) onAttached(names);
  });
}

export function retryUpload(key: string, itemKey: string): void {
  const file = readDraft(key).items.find((item) => item.key === itemKey)?.file;
  if (file) void carry(itemKey, file);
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
