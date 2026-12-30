import type { TextRun } from "./workspace.js";

const MARK = /[*_]/g;
const LINE_END = /[\n\r\u2028\u2029]|$/g;
const isSpace = (c: string): boolean => /\s/.test(c);
const isWord = (c: string): boolean => /[\w*]/.test(c);
const isLetter = (c = ""): boolean => /[\p{L}\p{N}_]/u.test(c);

/** « Warmly,<br>Our team »: a new line, for an assistant. Not « the <br> tag » nor « `<br>` », which are words. */
const NEW_LINE = /(?<![\s`])<br ?\/?> ?(?!`)|(?<!`) ?<br ?\/?>(?![\s`]|$)/gi;

/** The bold and italic words of a text that an assistant wrote. */
export const runsOf = (text: string): TextRun[] => read(text.includes("<") ? text.replace(NEW_LINE, "\n") : text, false);

/**
 * The same in a file, where other programs write more: `un*believ*able`, a mark inside another one,
 * `file_name` in italics. `_` inside a word is never a mark.
 */
export const fileRunsOf = (text: string, deep = 3): TextRun[] =>
  read(text, true).flatMap((run) => (deep > 1 && (run.bold || run.italic) ? fileRunsOf(run.text, deep - 1).map((inner) => ({ ...run, ...inner })) : [run]));

/**
 * The text is read once from left to right, however many marks never close: a file full of `*` and
 * `_` takes the time of its length, not of its square.
 */
function read(text: string, file: boolean): TextRun[] {
  const runs: TextRun[] = [];
  /** For each mark, up to where it is known not to close. */
  const open = new Map<string, number>();
  let lineEnd = -1;

  /** Where `mark` closes on the same line, with words between that touch both marks; -1 when nowhere. */
  const closing = (mark: string, start: number): number => {
    const from = start + mark.length;
    if (!text.startsWith(mark, start) || start < (open.get(mark) ?? 0) || from >= text.length || isSpace(text[from]!)) return -1;
    if (file && ((mark === text[from]) || (mark[0] === "_" && isLetter(text[start - 1])))) return -1;
    if (start > lineEnd) {
      LINE_END.lastIndex = start;
      lineEnd = LINE_END.exec(text)!.index;
    }
    let inside = false;
    for (let at = text.indexOf(mark, from + 1), next = 0; at >= 0 && at + mark.length <= lineEnd; at = text.indexOf(mark, next)) {
      next = at + 1;
      const opens = isSpace(text[at - 1]!);
      // `*one **two** three*`: a pair inside is not the end.
      const pair = file && mark.length === 1 && text[next] === mark && (opens || inside);
      if (pair) inside = opens;
      if (file && (pair || opens)) while (text[next] === mark[0]) next += 1;
      if (!opens && !pair && !(file && mark[0] === "_" && isLetter(text[at + mark.length]))) return at;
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
      const end = size === 1 && !file ? single(start) : closing(text[start]!.repeat(size), start);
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
