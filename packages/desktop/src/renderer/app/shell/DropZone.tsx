import { useEffect, useRef, useState } from "react";
import { useLocale } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Icon, toast } from "@cocoon/kit";
import { go } from "../areas.js";
import { openFiles } from "./openFiles.js";

const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes("Files");

function isFolder(item: DataTransferItem): boolean {
  return item.webkitGetAsEntry?.()?.isDirectory ?? false;
}

/**
 * A file dropped anywhere opens as work: in the conversation, or in a new one from home. What takes
 * its own drops, such as the field of the message, is left alone. `closed`: this page opens
 * nothing, and the file does not take its place in the browser either.
 */
export function DropZone({ sessionId, closed = false }: { sessionId: string | null; closed?: boolean }) {
  const t = useT(shellWords);
  const locale = useLocale();
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState("");
  const depth = useRef(0);

  useEffect(() => {
    const end = () => {
      depth.current = 0;
      setOver(false);
    };
    const enter = (event: DragEvent) => {
      if (!hasFiles(event) || closed) return;
      depth.current += 1;
      setOver(true);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth.current -= 1;
      if (depth.current <= 0) end();
    };
    const move = (event: DragEvent) => {
      if (!hasFiles(event) || event.defaultPrevented) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = closed ? "none" : "copy";
    };
    const drop = (event: DragEvent) => {
      end();
      if (!hasFiles(event) || event.defaultPrevented) return;
      // Else the browser leaves the page to show the file.
      event.preventDefault();
      if (closed) return;
      const items = [...(event.dataTransfer?.items ?? [])].filter((item) => item.kind === "file");
      if (items.some(isFolder)) {
        toast({ tone: "warning", text: t("folderDrop"), act: { label: t("folderAllow"), onPress: () => go({ page: "settings", section: "files" }) } });
        return;
      }
      const files = [...(event.dataTransfer?.files ?? [])];
      if (!files.length) return;
      setBusy(t("openingFile", { name: files.map((file) => file.name).join(", ") }));
      void openFiles(sessionId, files, locale).finally(() => setBusy(""));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", move);
    window.addEventListener("drop", drop);
    // A drop the field took and stopped still ends the picture here.
    window.addEventListener("drop", end, true);
    window.addEventListener("dragend", end);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", move);
      window.removeEventListener("drop", drop);
      window.removeEventListener("drop", end, true);
      window.removeEventListener("dragend", end);
    };
  }, [sessionId, closed, locale, t]);

  return (
    <>
      {over && (
        <div className="sh-drop" aria-hidden="true">
          <p className="sh-drop-words">
            <Icon name="file" size="l" />
            <strong>{t("dropTitle")}</strong>
            <span>{t("dropLine")}</span>
          </p>
        </div>
      )}
      <p className="sh-read" role="status">{busy}</p>
    </>
  );
}
