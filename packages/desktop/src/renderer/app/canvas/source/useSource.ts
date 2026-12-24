import { useCallback, useEffect, useState } from "react";
import { client } from "../../../client/store.js";
import type { PageSize } from "./layout.js";
import type { PDFDocumentProxy } from "./pdf.js";
import type { PdfView } from "./PdfView.js";

export type Trouble = "password" | "damaged" | "absent";

export type Source =
  | { state: "wait" }
  | { state: "failed"; why: Trouble }
  | { state: "pdf"; pdf: PDFDocumentProxy; first: PageSize; View: typeof PdfView }
  | { state: "image"; url: string; size: PageSize };

/** The bytes of the file, through the client. The reader of PDFs is loaded only when there is one to read. */
export function useSource(docId: string, mime: string): { source: Source; again: () => void } {
  const [source, setSource] = useState<Source>({ state: "wait" });
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let gone = false;
    const undo: Array<() => void> = [];
    /** Done now if one has already left, later if not. */
    const later = (act: () => void) => (gone ? act() : void undo.push(act));
    const show = (next: Source) => { if (!gone) setSource(next); };

    const open = async () => {
      show({ state: "wait" });
      let url: string;
      try {
        url = await client().sourceUrl(docId);
      } catch {
        return show({ state: "failed", why: "absent" });
      }
      later(() => URL.revokeObjectURL(url));
      if (gone) return;
      if (mime.startsWith("image/")) {
        try {
          return show({ state: "image", url, size: await measure(url) });
        } catch {
          return show({ state: "failed", why: "damaged" });
        }
      }
      let data: Uint8Array;
      try {
        data = new Uint8Array(await (await fetch(url)).arrayBuffer());
      } catch {
        return show({ state: "failed", why: "absent" });
      }
      const [{ openPdf, troubleOf }, { PdfView: View }] = await Promise.all([import("./pdf.js"), import("./PdfView.js")]);
      if (gone) return;
      const task = openPdf(data);
      later(() => void task.destroy());
      try {
        const pdf = await task.promise;
        const { width, height } = (await pdf.getPage(1)).getViewport({ scale: 1 });
        show({ state: "pdf", pdf, first: { width, height }, View });
      } catch (error) {
        show({ state: "failed", why: troubleOf(error) });
      }
    };
    open().catch(() => show({ state: "failed", why: "damaged" }));

    return () => {
      gone = true;
      for (const act of undo) act();
    };
  }, [docId, mime, turn]);

  return { source, again: useCallback(() => setTurn((n) => n + 1), []) };
}

function measure(url: string): Promise<PageSize> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => (image.naturalWidth ? resolve({ width: image.naturalWidth, height: image.naturalHeight }) : reject(new Error("empty")));
    image.onerror = () => reject(new Error("unreadable"));
    image.src = url;
  });
}
