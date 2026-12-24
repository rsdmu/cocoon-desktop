import type { Author, Bilingual, Block, CanvasDoc, Cell, DocContent, DocSummary, LocaleCode, TextRun } from "@cocoon/shared";

/** Small makers for the invented office. Everything here is fiction: no real person, place or address. */
export interface Ctx {
  locale: LocaleCode;
  /** One language of the person's own content. */
  t: (en: string, fr: string) => string;
  /** A date some minutes ago. */
  ago: (minutes: number) => string;
}

export function makeCtx(locale: LocaleCode, now = Date.now()): Ctx {
  return {
    locale,
    t: (en, fr) => (locale === "fr" ? fr : en),
    ago: (minutes) => new Date(now - minutes * 60_000).toISOString(),
  };
}

export const both = (en: string, fr: string): Bilingual => ({ en, fr });

const runs = (text: string | TextRun[]): TextRun[] => (typeof text === "string" ? [{ text }] : text);
export const h = (id: string, level: 1 | 2 | 3, text: string, author: Author = "source"): Block => ({ id, type: "heading", level, runs: runs(text), author });
export const p = (id: string, text: string | TextRun[], author: Author = "source"): Block => ({ id, type: "paragraph", runs: runs(text), author });
export const li = (id: string, text: string | TextRun[], ordered = false, author: Author = "source"): Block => ({ id, type: "list_item", ordered, indent: 0, runs: runs(text), author });

export const text = (value: string, bold = false): Cell => ({ value, format: "general", ...(bold ? { bold } : {}) });
export const money = (value: number): Cell => ({ value, format: "currency" });
export const sum = (formula: string, value: number, format: Cell["format"] = "currency", bold = false): Cell => ({ value, formula, format, ...(bold ? { bold } : {}) });

export function doc(ctx: Ctx, id: string, title: string, content: DocContent, more: Partial<CanvasDoc> = {}): CanvasDoc {
  return {
    id, title, origin: "file", sourcePath: null, savedPath: null, revision: 1, savedRevision: 1, content, warnings: [],
    createdAt: ctx.ago(2000), updatedAt: ctx.ago(30), canUndo: false, canRedo: false, ...more,
  };
}

export const summaryOf = (d: CanvasDoc): DocSummary => ({
  id: d.id, title: d.title, kind: d.content.kind, origin: d.origin, sourcePath: d.sourcePath, updatedAt: d.updatedAt,
  unsaved: d.revision !== d.savedRevision,
});
