import type { TextRun } from "@cocoon/shared";

const MARK = /[*_]/g;
const LINE_END = /[\n\r\u2028\u2029]|$/g;
const isSpace = (c: string): boolean => /\s/.test(c);
const isWord = (c: string): boolean => /[\w*]/.test(c);

/**
 * The bold and italic words of a text. It is read once from left to right, however many marks never
 * close: a file full of `*` and `_` takes the time of its length, not of its square.
 */
export function runsOf(text: string): TextRun[] {
  const runs: TextRun[] = [];
  /** For each mark, up to where it is known not to close. */
  const open = new Map<string, number>();
  let lineEnd = -1;

  /** Where `mark` closes on the same line, with words between that touch both marks; -1 when nowhere. */
  const closing = (mark: string, start: number): number => {
    const from = start + mark.length;
    if (!text.startsWith(mark, start) || start < (open.get(mark) ?? 0) || from >= text.length || isSpace(text[from]!)) return -1;
    if (start > lineEnd) {
      LINE_END.lastIndex = start;
      lineEnd = LINE_END.exec(text)!.index;
    }
    for (let at = text.indexOf(mark, from + 1); at >= 0 && at + mark.length <= lineEnd; at = text.indexOf(mark, at + 1)) {
      if (!isSpace(text[at - 1]!)) return at;
    }
    open.set(mark, lineEnd);
    return -1;
  };

  /** One mark, for words without any other: `_word_`, not `file_name_2`. */
  const single = (start: number): number => {
    if (start > 0 && isWord(text[start - 1]!)) return -1;
    MARK.lastIndex = start + 1;
    const at = MARK.exec(text)?.index ?? -1;
    const holds = at > start + 1 && text[at] === text[start] && !isSpace(text[start + 1]!) && !isSpace(text[at - 1]!);
    return holds && !(at + 1 < text.length && isWord(text[at + 1]!)) ? at : -1;
  };

  let at = 0;
  let next = 0;
  for (MARK.lastIndex = 0; MARK.exec(text); MARK.lastIndex = next) {
    const start = MARK.lastIndex - 1;
    next = start + 1;
    for (const size of [3, 2, 1]) {
      const end = size === 1 ? single(start) : closing(text[start]!.repeat(size), start);
      if (end < 0) continue;
      if (start > at) runs.push({ text: text.slice(at, start) });
      runs.push({ text: text.slice(start + size, end), ...(size > 1 ? { bold: true } : {}), ...(size !== 2 ? { italic: true } : {}) });
      at = next = end + size;
      break;
    }
  }
  if (at < text.length || !runs.length) runs.push({ text: text.slice(at) });
  return runs;
}
