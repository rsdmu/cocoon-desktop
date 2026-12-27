import { useState, type ClipboardEvent, type DragEvent } from "react";
import type { Attachment } from "@cocoon/shared";
import { client } from "../../../client/store.js";
import { ClientError } from "../../../client/types.js";
import { composerWords } from "../../../i18n/composer.js";
import { useSay, useT } from "../../../i18n/index.js";
import { toast } from "@cocoon/kit";
import { changeDraft, readDraft, type DraftItem } from "./drafts.js";
import { attach, baseName, detach, dropped, pastedFiles, refuseFolder, retryUpload, uploadFiles } from "./files.js";

const carriesFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes("Files");

interface AttachInput {
  key: string;
  /** The message is on its way: nothing is added to it. */
  still: boolean;
  tell: (words: string) => void;
  focus: () => void;
}

/** Every way a thing joins the message: chosen, dropped, pasted, mentioned. */
export function useAttach({ key, still, tell, focus }: AttachInput) {
  const t = useT(composerWords);
  const say = useSay();
  const [over, setOver] = useState(false);

  const add = (attachment: Attachment) => {
    attach(key, attachment);
    tell(t("attached", { name: attachment.name }));
  };
  const addFiles = (files: File[]) => {
    if (still) return;
    uploadFiles(key, files, (names) => tell(names.length === 1 ? t("attached", { name: names[0] }) : t("attachedMany", { n: names.length })));
    focus();
  };
  const pick = async (kind: "file" | "folder") => {
    try {
      const { picked } = await client().pick(kind);
      for (const path of picked) add({ kind, path, name: baseName(path) });
    } catch (error) {
      toast({ text: error instanceof ClientError ? say(error.words) : t("pickFailed"), tone: "danger" });
    }
    focus();
  };

  return {
    over, add, addFiles, pick,
    retry: (item: DraftItem) => retryUpload(key, item.key),
    remove: (item: DraftItem) => {
      detach(key, item.key);
      tell(t("removed", { name: item.name }));
      focus();
    },
    removeAll: () => {
      changeDraft(key, () => ({ items: [] }));
      tell(t("removedAll"));
      focus();
    },
    onPaste: (event: ClipboardEvent) => {
      const already = readDraft(key).items.filter((item) => item.pasted).length;
      const files = pastedFiles(event.clipboardData, (n) => t("pasted", { n }), already);
      if (!files.length) return;
      event.preventDefault();
      addFiles(files);
    },
    drop: {
      onDragOver: (event: DragEvent) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setOver(true);
      },
      onDragLeave: (event: DragEvent) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      },
      onDrop: (event: DragEvent) => {
        setOver(false);
        if (!carriesFiles(event)) return;
        event.preventDefault();
        if (still) return;
        const { files, folders } = dropped(event.dataTransfer);
        for (const name of folders) refuseFolder(key, name);
        addFiles(files);
      },
    },
  };
}
