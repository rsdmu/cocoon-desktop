import type { DocContent, ExportFormat } from "@cocoon/shared";

/** Which files open, and what each kind of work can become. */
const MB = 1024 * 1024;
export const MAX_BYTES = 100 * MB;
/** What a file may hold once it is unpacked or cut into pieces: past this, reading it takes the memory of a small computer. */
export const MAX_UNPACKED = 250 * MB;
export const MAX_XML = 40 * MB;
export const MAX_LINES = 200_000;
export const MAX_CELLS = 1_000_000;
export class TooLarge extends Error {}

export const MIME: Record<ExportFormat, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  eml: "message/rfc822",
  pdf: "application/pdf",
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  csv: "text/csv; charset=utf-8",
};
export const SOURCES: Record<string, string> = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".tif": "image/tiff", ".tiff": "image/tiff" };
export const OPENS = new Set([".docx", ".xlsx", ".pptx", ".csv", ".eml", ".txt", ".md", ".markdown", ...Object.keys(SOURCES)]);

/** What each kind of work can become. */
export const BECOMES: Record<DocContent["kind"], ExportFormat[]> = {
  text: ["docx", "pdf", "md", "txt"],
  sheet: ["xlsx", "csv", "pdf"],
  slides: ["pptx", "pdf", "md", "txt"],
  email: ["eml", "docx", "pdf", "md", "txt"],
  source: ["docx", "pdf", "md", "txt"],
};
