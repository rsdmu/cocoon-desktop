/**
 * The part of Office.js and of the Word object model that the pane uses, and nothing else.
 * Written by hand so that no dependency is added. The names are Microsoft's.
 */
export interface Loadable {
  load(what: string | { select: string; top?: number }): void;
}
export interface Items<T> extends Loadable {
  items: T[];
}

export interface WordFont extends Loadable {
  bold: boolean | null;
  italic: boolean | null;
  underline: string | null;
}

export interface Reviewed {
  value: string;
}

export interface WordRange extends Loadable {
  text: string;
  font: WordFont;
  paragraphs: Items<WordParagraph>;
  insertText(text: string, where: "Replace" | "Start" | "End"): WordRange;
  expandTo(other: WordRange): WordRange;
  delete(): void;
  select(mode?: "Select" | "Start" | "End"): void;
  /** WordApi 1.4 */
  getReviewedText(version: "Original" | "Current"): Reviewed;
}

export interface WordParagraph extends Loadable {
  text: string;
  /** Null-ish names (« Other ») are styles of the person's own. */
  styleBuiltIn: string;
  style: string;
  alignment: string;
  isListItem: boolean;
  tableNestingLevel: number;
  /** WordApi 1.6 */
  uniqueLocalId: string;
  font: WordFont;
  listItemOrNullObject: { isNullObject: boolean; level: number; listString: string };
  parentTableOrNullObject: WordTable;
  getTextRanges(endingMarks: string[], trimSpacing: boolean): Items<WordRange>;
  getReviewedText(version: "Original" | "Current"): Reviewed;
  insertText(text: string, where: "Replace" | "Start" | "End"): WordRange;
  insertParagraph(text: string, where: "Before" | "After"): WordParagraph;
  insertTable(rows: number, columns: number, where: "Before" | "After", values: string[][]): WordTable;
  select(mode?: "Select" | "Start" | "End"): void;
  delete(): void;
}

export interface WordTable extends Loadable {
  isNullObject: boolean;
  values: string[][];
  nestingLevel: number;
  headerRowCount: number;
  styleBuiltIn: string;
  getCell(row: number, column: number): { value: string };
  addRows(where: "Start" | "End", count: number, values: string[][]): void;
  deleteRows(start: number, count: number): void;
  insertParagraphAfter(text: string): WordParagraph;
  insertParagraphBefore(text: string): WordParagraph;
  insertTable(rows: number, columns: number, where: "Before" | "After", values: string[][]): WordTable;
  select(mode?: "Select" | "Start" | "End"): void;
  delete(): void;
}

export interface WordEventSource {
  add(handler: () => Promise<void>): void;
}

export interface WordContext {
  document: Loadable & {
    body: {
      paragraphs: Items<WordParagraph>;
      tables: Items<WordTable>;
      insertParagraph(text: string, where: "Start" | "End"): WordParagraph;
      insertTable(rows: number, columns: number, where: "Start" | "End", values: string[][]): WordTable;
    };
    getSelection(): WordRange;
    /** WordApi 1.4 */
    changeTrackingMode: "Off" | "TrackAll" | "TrackMineOnly";
    /** WordApi 1.6 */
    onParagraphAdded: WordEventSource;
    onParagraphChanged: WordEventSource;
    onParagraphDeleted: WordEventSource;
    properties: { title: string };
  };
  sync(): Promise<void>;
}

export interface WordApi {
  run<T>(act: (context: WordContext) => Promise<T>): Promise<T>;
}

export interface OfficeApi {
  onReady(): Promise<{ host: string | null; platform: string | null }>;
  EventType: { DocumentSelectionChanged: string };
  context: {
    displayLanguage?: string;
    officeTheme?: { bodyBackgroundColor?: string; isDarkTheme?: boolean };
    requirements: { isSetSupported(name: string, version: string): boolean };
    document: {
      url?: string | null;
      addHandlerAsync(type: string, handler: () => void): void;
      settings: { get(name: string): unknown; set(name: string, value: unknown): void; saveAsync(done?: () => void): void };
    };
  };
}

export type OfficeState = { kind: "ready"; office: OfficeApi; word: WordApi } | { kind: "missing" | "outside" | "old" };

type OfficeWindow = { Office?: OfficeApi; Word?: WordApi };

/** Office answers in well under a second inside Word; in a plain browser it can stay silent. */
const READY_WITHIN_MS = 10_000;

export async function openOffice(host: OfficeWindow = window as unknown as OfficeWindow, within = READY_WITHIN_MS): Promise<OfficeState> {
  const office = host.Office;
  if (!office) return { kind: "missing" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), within);
  });
  const info = await Promise.race([office.onReady(), late]);
  clearTimeout(timer);
  if (info?.host !== "Word" || !host.Word) return { kind: "outside" };
  if (!supports(office, "1.3")) return { kind: "old" };
  return { kind: "ready", office, word: host.Word };
}

export function supports(office: OfficeApi, version: string): boolean {
  return office.context.requirements.isSetSupported("WordApi", version);
}

export function officeLocale(office: OfficeApi | null): "en" | "fr" {
  const tag = office?.context.displayLanguage || navigator.language;
  return /^fr\b/i.test(tag) ? "fr" : "en";
}

/** Word's own theme, else the system's. */
export function officeIsDark(office: OfficeApi | null): boolean {
  const theme = office?.context.officeTheme;
  if (typeof theme?.isDarkTheme === "boolean") return theme.isDarkTheme;
  const ground = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(theme?.bodyBackgroundColor ?? "");
  if (ground) {
    const [r, g, b] = ground.slice(1).map((part) => parseInt(part, 16));
    return 0.299 * r + 0.587 * g + 0.114 * b < 128;
  }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

/** The name of the file, never its folder. */
export function documentTitle(office: OfficeApi, untitled: string): string {
  const url = office.context.document.url ?? "";
  const last = url.split(/[\\/]/).pop()?.split("?")[0] ?? "";
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // A « % » that is part of the name itself.
  }
  return name.replace(/\.(docx?|docm|dotx|dotm|rtf|odt)$/i, "").trim() || untitled;
}

const SESSION_KEY = "cocoon.conversation";

export function savedSession(office: OfficeApi): string | null {
  const value = office.context.document.settings.get(SESSION_KEY);
  return typeof value === "string" && /^[\w-]{1,100}$/.test(value) ? value : null;
}

/** Kept in the settings of the document: they travel with the file and are not in its text. */
export function saveSession(office: OfficeApi, id: string): void {
  office.context.document.settings.set(SESSION_KEY, id);
  office.context.document.settings.saveAsync();
}
