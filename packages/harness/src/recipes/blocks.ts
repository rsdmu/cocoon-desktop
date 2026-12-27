import type { Outcome, PieceKind, Task, TaskInput } from "../types.js";
import { languageOf } from "../understand/language.js";
import { countWords } from "../understand/words.js";
import { NOTE } from "./words.js";

/** A stretch of text to work on: a block of the open document, or a paragraph of what was given. */
export interface Stretch { blockId?: string; kind: PieceKind; text: string }

const paragraphs = (texts: string[], ids: string[] = []): Stretch[] =>
  texts.map((text, i) => ({ kind: "paragraph" as const, text: text.trim(), ...(ids[i] ? { blockId: ids[i] } : {}) })).filter((s) => s.text);

function given(input: TaskInput): Stretch[] {
  return input.sources.flatMap((source): Stretch[] => {
    switch (source.kind) {
      case "text":
        return paragraphs(source.paragraphs);
      case "pages":
        return paragraphs(source.pages.flatMap((page) => page.split(/\n\s*\n/)));
      case "mail":
        return paragraphs(source.turns.flatMap((turn) => turn.text.split(/\n\s*\n/)));
      case "slides":
        return source.slides.flatMap((slide) => [...(slide.title ? [{ kind: "heading" as const, text: slide.title }] : []), ...paragraphs(slide.body.split("\n"))]);
      case "sheet":
        return paragraphs(source.sheets.flatMap((sheet) => sheet.rows.map((row) => row.join(" | "))));
    }
  });
}

/** What the task works on: the selection when there is one, else all of it. */
export function stretchesOf(task: Task): Stretch[] {
  const { target } = task.input;
  if (!target) return given(task.input);
  const selected = new Set(target.selected ?? []);
  return target.blocks.filter((b) => b.text.trim() && (!selected.size || selected.has(b.id))).map((b) => ({ blockId: b.id, kind: b.kind, text: b.text }));
}

export const wordsOf = (stretches: Stretch[]): number => stretches.reduce((n, s) => n + countWords(s.text), 0);

/** Neighbours put together while they stay short enough for one step. */
export function grouped(stretches: Stretch[], limit: number): Stretch[][] {
  const groups: Stretch[][] = [];
  let size = 0;
  for (const stretch of stretches) {
    const words = countWords(stretch.text);
    const last = groups.at(-1);
    if (last && size + words <= limit) {
      last.push(stretch);
      size += words;
    } else {
      groups.push([stretch]);
      size = words;
    }
  }
  return groups;
}

/** Said to the person, in the language they ask in: « translate into French » is not answered in French. */
export function noText({ input }: Task): Outcome {
  return { kind: "answer", text: NOTE.nothing[languageOf(input.request, input.ui)], empty: true, citations: [], findings: [], notes: [] };
}
