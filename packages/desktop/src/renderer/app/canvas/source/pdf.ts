/// <reference types="vite/client" />
import { AnnotationMode, GlobalWorkerOptions, TextLayer, getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

/**
 * The reader of PDFs. Loaded with the viewer only. Everything it needs comes from our own origin:
 * the worker, the fonts every PDF expects, the tables of Asian letters, the decoders of scans.
 * No script of a PDF is ever run, no link of it is followed.
 */
GlobalWorkerOptions.workerSrc = workerUrl;

// Not the .ttf files of standard_fonts: they are GPL. The computer's own fonts stand in for them.
const files = import.meta.glob<string>(
  [
    "../../../../../../../node_modules/pdfjs-dist/cmaps/*.bcmap",
    "../../../../../../../node_modules/pdfjs-dist/standard_fonts/*.pfb",
    "../../../../../../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm",
  ],
  { query: "?url&no-inline", import: "default", eager: true },
);
const byName = new Map(Object.entries(files).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1), url]));

class OwnFiles {
  async fetch({ filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const url = byName.get(filename);
    if (!url) throw new Error(`Not bundled: ${filename}`);
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`Not found: ${filename}`);
    return new Uint8Array(await answer.arrayBuffer());
  }
}

export type PdfTrouble = "password" | "damaged";

export function troubleOf(error: unknown): PdfTrouble {
  return error instanceof Error && error.name === "PasswordException" ? "password" : "damaged";
}

export function openPdf(data: Uint8Array): PDFDocumentLoadingTask {
  return getDocument({
    data,
    BinaryDataFactory: OwnFiles,
    cMapPacked: true,
    useSystemFonts: true,
    useWorkerFetch: false,
    disableWorkerRendering: true,
    enableXfa: false,
    maxImageSize: 64_000_000,
    verbosity: 0,
  });
}

/** The words of a page and where each piece of its text layer begins in them. */
export interface PageWords {
  text: string;
  starts: number[];
}

export async function readWords(pdf: PDFDocumentProxy, page: number): Promise<PageWords> {
  const { items } = await (await pdf.getPage(page)).getTextContent();
  const starts: number[] = [];
  let text = "";
  for (const item of items) {
    if (!("str" in item)) continue;
    starts.push(text.length);
    text += item.str + (item.hasEOL ? "\n" : "");
  }
  return { text, starts };
}

export { AnnotationMode, TextLayer };
export type { PDFDocumentProxy };
