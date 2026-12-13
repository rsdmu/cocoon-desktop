import type { ActionSafetyClass } from "./types.js";

/**
 * Typed tool registry defining Cocoon's bounded MCP tool surface.
 * Every tool has an explicit safety class enforced at the shared policy boundary.
 */
export interface CocoonToolDescriptor {
  name: string;
  adapter: "docx" | "excel" | "pptx" | "docs_ocr" | "email" | "connectors";
  safetyClass: ActionSafetyClass;
  requiresApproval: boolean;
  description: string;
}

export const COCOON_TOOLS: readonly CocoonToolDescriptor[] = [
  // Word (safe-docx adapter)
  {
    name: "word_read",
    adapter: "docx",
    safetyClass: "read_only",
    requiresApproval: false,
    description: "Read structured text, headings, lists, tables, and metadata from a DOCX file.",
  },
  {
    name: "word_create",
    adapter: "docx",
    safetyClass: "local_write_recoverable",
    requiresApproval: false,
    description: "Create an editable DOCX letter or report with headings, lists, tables, images, and templates.",
  },
  {
    name: "word_edit",
    adapter: "docx",
    safetyClass: "local_write_recoverable",
    requiresApproval: false,
    description: "Apply recoverable, tracked-change or clean edits to an existing DOCX file with stale-edit checks.",
  },
  {
    name: "word_compare",
    adapter: "docx",
    safetyClass: "read_only",
    requiresApproval: false,
    description: "Compare two DOCX versions and output redline changes and summary.",
  },

  // Excel (excel-mcp-server adapter)
  {
    name: "excel_read",
    adapter: "excel",
    safetyClass: "read_only",
    requiresApproval: false,
    description: "Read sheets, cells, tables, formulas, and calculated values from an XLSX workbook.",
  },
  {
    name: "excel_create_or_edit",
    adapter: "excel",
    safetyClass: "local_write_recoverable",
    requiresApproval: false,
    description: "Create or edit XLSX tables, formatting, bar/line/pie charts, and recalculate declared formulas.",
  },
  {
    name: "excel_evaluate_formulas",
    adapter: "excel",
    safetyClass: "read_only",
    requiresApproval: false,
    description: "Calculate declared Excel formulas locally and report unsupported or uncalculated formulas.",
  },

  // PowerPoint (python-pptx adapter)
  {
    name: "pptx_read",
    adapter: "pptx",
    safetyClass: "read_only",
    requiresApproval: false,
    description: "Inspect slides, layouts, text, tables, pictures, and charts in a PPTX deck.",
  },
  {
    name: "pptx_create_or_edit",
    adapter: "pptx",
    safetyClass: "local_write_recoverable",
    requiresApproval: false,
    description: "Create or update template-based PPTX slides with text, images, tables, and editable charts.",
  },

  // Documents, OCR, and Local Search (tesseract + tessdata_fast + PyMuPDF + fastembed/FTS5)
  {
    name: "docs_extract_and_ocr",
    adapter: "docs_ocr",
    safetyClass: "read_only",
    requiresApproval: false,
    description: "Extract text from PDFs or run offline EN/FR Tesseract OCR on scans with page/line citations.",
  },
  {
    name: "docs_index_folder",
    adapter: "docs_ocr",
    safetyClass: "local_write_recoverable",
    requiresApproval: false,
    description: "Index an approved local folder into Cocoon's local encrypted/private hybrid search index.",
  },
  {
    name: "docs_search",
    adapter: "docs_ocr",
    safetyClass: "read_only",
    requiresApproval: false,
    description: "Search indexed approved folders and return verifiable source paths and page/line citations.",
  },

  // Email (local drafting + approval-gated sending)
  {
    name: "email_draft",
    adapter: "email",
    safetyClass: "local_write_recoverable",
    requiresApproval: false,
    description: "Draft, rewrite, summarize, or prepare an email reply locally and optionally export an .eml file.",
  },
  {
    name: "email_send",
    adapter: "email",
    safetyClass: "external_action",
    requiresApproval: true,
    description: "Send an email through an optional connected account; strictly requires explicit user approval.",
  },

  // Optional Online Connectors (read-only default, write/external always requires approval)
  {
    name: "connector_read",
    adapter: "connectors",
    safetyClass: "read_only",
    requiresApproval: false,
    description: "Read items from an explicitly connected optional account (Google Workspace or Microsoft 365).",
  },
  {
    name: "connector_external_action",
    adapter: "connectors",
    safetyClass: "external_action",
    requiresApproval: true,
    description: "Upload, share, send, delete, or submit via an optional connector; requires explicit approval.",
  },
];
