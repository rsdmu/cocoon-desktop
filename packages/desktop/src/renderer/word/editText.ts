import { diffWords, type TextRun } from "@cocoon/shared";
import type { WordContext, WordParagraph, WordRange } from "./office.js";
import type { Abilities } from "./readDoc.js";

/** [from, to) of the old text becomes `words`; from = to inserts. */
interface Edit {
  from: number;
  to: number;
  words: string;
}

function editsOf(before: string, after: string): Edit[] {
  const edits: Edit[] = [];
  let at = 0;
  let open: Edit | null = null;
  for (const { kind, text } of diffWords(before, after)) {
    if (kind === "same") {
      open = null;
      at += text.length;
      continue;
    }
    if (!open) edits.push((open = { from: at, to: at, words: "" }));
    if (kind === "added") open.words += text;
    else open.to = at += text.length;
  }
  return edits;
}

/**
 * The fewest pieces to write again, so that bold words, links and notes around them stay as they
 * are. Word decides where a piece ends: a change inside one takes the whole piece. In the answer,
 * `from` and `to` count pieces.
 */
export function pieceEdits(cut: readonly string[], after: string): Edit[] {
  const before = cut.join("");
  const starts = [0];
  for (const piece of cut) starts.push(starts[starts.length - 1] + piece.length);
  const holding = (at: number) => starts.filter((start) => start <= at).length - 1;
  const inserts = ({ from, to }: Edit) => from === to && starts.includes(from);
  const endOf = (edit: Edit) => (inserts(edit) ? holding(edit.from) : holding(Math.max(edit.from, edit.to - 1)) + 1);

  const apart: Edit[] = [];
  for (const edit of editsOf(before, after)) {
    const last = apart.at(-1);
    if (last && starts[endOf(last)] > edit.from) {
      last.words += before.slice(last.to, edit.from) + edit.words;
      last.to = edit.to;
    } else apart.push(edit);
  }
  return apart.map((edit) => {
    const from = holding(edit.from);
    const to = endOf(edit);
    return { from, to, words: before.slice(starts[from], edit.from) + edit.words + before.slice(edit.to, starts[to]) };
  });
}

interface Piece {
  range: WordRange;
  text: string;
}

/** The words of a paragraph as Word cuts them, without those a tracked change already struck out. */
async function pieces(context: WordContext, paragraph: WordParagraph, can: Abilities): Promise<Piece[]> {
  const ranges = paragraph.getTextRanges([" "], false);
  ranges.load("text");
  await context.sync();
  if (!can.review) return ranges.items.map((range) => ({ range, text: range.text }));
  const reviewed = ranges.items.map((range) => range.getReviewedText("Current"));
  await context.sync();
  return ranges.items.map((range, i) => ({ range, text: reviewed[i].value })).filter((piece) => piece.text !== "");
}

export async function editText(context: WordContext, paragraph: WordParagraph, before: string, after: string, can: Abilities): Promise<void> {
  if (before === after) return;
  const found = await pieces(context, paragraph, can);
  if (found.length === 0 || found.map((piece) => piece.text).join("") !== before) {
    // Word cuts this paragraph in a way that cannot be matched: the paragraph is replaced, still tracked.
    paragraph.insertText(after, "Replace");
    await context.sync();
    return;
  }
  // From the end, so that no place moves before it is used.
  for (const { from, to, words } of pieceEdits(found.map((piece) => piece.text), after).reverse()) {
    if (from === to) {
      if (from < found.length) found[from].range.insertText(words, "Start");
      else found[found.length - 1].range.insertText(words, "End");
      continue;
    }
    const first = found[from].range;
    const span = to - from > 1 ? first.expandTo(found[to - 1].range) : first;
    if (words) span.insertText(words, "Replace");
    else span.delete();
  }
  await context.sync();
}

const marked = (runs: readonly TextRun[]) => runs.some((run) => run.bold || run.italic || run.underline);

/** Puts the bold, italic and underline that the proposal adds. It never takes any away. */
export async function editMarks(context: WordContext, paragraph: WordParagraph, before: readonly TextRun[], after: readonly TextRun[], can: Abilities): Promise<void> {
  const same = before.length === 1 && after.length === 1
    && !!before[0].bold === !!after[0].bold && !!before[0].italic === !!after[0].italic && !!before[0].underline === !!after[0].underline;
  if (same || !marked(after)) return;
  const found = await pieces(context, paragraph, can);
  let at = 0;
  for (const { range, text } of found) {
    const middle = at + text.trimEnd().length / 2;
    at += text.length;
    let end = 0;
    const run = after.find((one) => (end += one.text.length) > middle);
    if (run?.bold) range.font.bold = true;
    if (run?.italic) range.font.italic = true;
    if (run?.underline) range.font.underline = "Single";
  }
  await context.sync();
}
