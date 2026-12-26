import { blockText, type Block, type DocContent, type SourcePage } from "@cocoon/shared";

/** One sentence, one line or one row of a version: the smallest thing that is shown as different. */
export interface Piece {
  /** Its exact words, on one line. */
  text: string;
  /** What is compared: its words alone, without capitals, punctuation nor numbering. */
  words: string[];
  key: string;
  /** The same with capitals and punctuation, to say when only those changed. */
  strict: string;
  /** « 3.1 », « Article 4 », « b »: the numbering it starts with. */
  lead: string;
  /** « paragraph 5 », « page 3 », as the readers of files say it. */
  place: string;
  /** The part that stands at this place: the start of a sentence that goes on over the page. */
  excerpt: string;
  /** The paragraph or the table it is in: what is added together is told together. */
  part: number;
  row: boolean;
}

/** A sign that counts as a word is one that changes what is said: an amount, a sign before a number, a ticked box. */
const WORD = /[\p{L}\p{M}\p{N}]+(?:['.,:/-][\p{L}\p{M}\p{N}]+)*|[$€£¥%‰°§+=<>±×÷☐☑☒✓✗✔✘]|-(?=\d)/gu;
const SAME_SIGN: ReadonlyArray<[RegExp, string]> = [[/[’‘ʼ]/g, "'"], [/[“”«»„]/g, '"'], [/[‐‑‒–—−]/g, "-"], [/…/g, "..."]];

/** One way to write each sign: two programs never write quotes, dashes and spaces alike. */
function evened(text: string): string {
  let out = text.replace(/[\u00ad\u200b-\u200d\ufeff]/g, "").normalize("NFKC");
  for (const [sign, one] of SAME_SIGN) out = out.replace(sign, one);
  return out.replace(/\s+/g, " ").trim();
}

/** « 3. », « b) », « (iv) », and the bullets: where a line stands, not what it says. « 820. » is the end of a sentence. */
const BULLET = /^(?:[•●○▪■◦·*]|-(?=\s))\s*/;
const NUMBER = /^(?:\(?(?:\d{1,3}(?:\.\d{1,3})*|[ivxl]{1,6}|[a-z])\)|\d{1,2}(?:\.\d{1,3})*\.)(?=\s|$)/i;
/** « 3.1 Rent », « Article 5 Rent »: without a stop, only before a capital. « 3.5 hours » is an amount, « Section 3 applies » a sentence. */
const LEVELS = /^\d{1,3}(?:\.\d{1,3})+(?=\s+\p{Lu})/u;
const NAMED = /^(?:article|section|clause|chapter|chapitre|annexe?|appendix|schedule|part|partie)\s+(?:\d{1,3}(?:\.\d{1,3})*|[ivxlc]{1,6}|[a-z])(?![\p{L}\p{N}])/iu;
const AFTER_NAME = /^\s*(?:[.):-]+(?=\s|$)|$|(?=\s\p{Lu}))/u;

function numbering(line: string): string {
  const named = NAMED.exec(line)?.[0];
  const stop = named && AFTER_NAME.exec(line.slice(named.length));
  return stop ? named + stop[0] : (NUMBER.exec(line) ?? LEVELS.exec(line))?.[0] ?? "";
}

/** « 1⇥Rent »: some programs write a number or a bullet, then a tab. */
const TABBED = /^\s*(?:(\d{1,3}(?:\.\d{1,3})*[.)]?|\(?[a-z]{1,4}[.)])|[•●○▪■◦·*–-])\t+/i;

function leadOf(line: string): { lead: string; rest: string } {
  const bare = line.replace(BULLET, "");
  const said = numbering(bare);
  // « 500. », alone on its line, is an amount: nothing stands after it to be numbered.
  const lead = /^\d+\.$/.test(bare) ? "" : said;
  return { lead: lead.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, " ").replace(/[. ]+$/, "").trim(), rest: bare.slice(lead.length).trim() };
}

interface Line {
  text: string;
  place: string;
  part: number;
  row?: boolean;
  /** Where the words go on at another place: over the page. */
  turns?: Array<{ at: number; place: string }>;
}

function pieceOf({ text, place, part, row = false }: Line, first: boolean, excerpt = text): Piece {
  const tabbed = first && !row ? TABBED.exec(text) : null;
  const own = evened(tabbed ? text.slice(tabbed[0].length) : text);
  const { lead, rest } = tabbed ? { lead: (tabbed[1] ?? "").toLowerCase().replace(/[().]+$|^\(/g, ""), rest: own } : first && !row ? leadOf(own) : { lead: "", rest: own };
  const words = rest.toLowerCase().match(WORD) ?? [];
  const shown = text.replace(/\s+/g, " ").trim().replace(first && !row ? BULLET : /^$/, "");
  return { text: shown, words, key: words.join(" "), strict: rest, lead, place, excerpt: excerpt.replace(/\s+/g, " ").trim(), part, row };
}

/** A stop after these does not end a sentence. */
const SHORT = /(?:^|[\s("«])(?:m|mm|mr|mrs|ms|mme|mmes|mlle|me|dr|drs|pr|prof|st|ste|no|nos|n|art|al|p|pp|vol|ch|cf|ex|inc|ltd|ltee|ltée|co|corp|dept|dép|env|tel|tél|app|apt|av|ave|boul|blvd|vs|e\.g|i\.e|c\.-à-d|p\.\s?ex)\.$/iu;
/** « J. Mercer »; « 23 h. » does end one. */
const INITIAL = /(?:^|[\s("«.-])\p{Lu}\.$/u;
const END = /(?<![.!?…])[.!?…]+["'”’»)\]]*\s+(?=["'“‘«([]*[\p{Lu}\d])/gu;

/** Each sentence of a paragraph, by where it starts. */
function sentencesOf(text: string): string[] {
  const out: string[] = [];
  let from = 0;
  for (const stop of text.matchAll(END)) {
    const end = stop.index + stop[0].length;
    const said = text.slice(from, stop.index + 1);
    // « 3. Rent »: the number of a paragraph is not a sentence.
    if (SHORT.test(said.slice(-12)) || INITIAL.test(said.slice(-3)) || /^\s*\(?[\p{L}\p{N}.]{1,9}\.$/u.test(said)) continue;
    out.push(text.slice(from, end));
    from = end;
  }
  out.push(text.slice(from));
  return out.filter((one) => one.trim());
}

/** A sentence over two pages is at the one that holds the most of it. */
function standing(line: Line, from: number, to: number): { place: string; excerpt: string } {
  const stops = [{ at: 0, place: line.place }, ...(line.turns ?? [])];
  const shares = stops.map(({ at, place }, i) => {
    const [start, end] = [Math.max(from, at), Math.min(to, stops[i + 1]?.at ?? line.text.length)];
    return { place, excerpt: start < end ? line.text.slice(start, end) : "" };
  });
  return shares.reduce((most, one) => (one.excerpt.length > most.excerpt.length ? one : most));
}

const piecesOf = (lines: Line[]): Piece[] =>
  lines.flatMap((line) => {
    if (line.row) return [pieceOf(line, true)];
    let to = 0;
    return sentencesOf(line.text).map((text, i) => {
      const from = to;
      to += text.length;
      const { place, excerpt } = standing(line, from, to);
      return pieceOf({ ...line, text, place }, i === 0, excerpt);
    });
    // « Article 5 » alone on its line says nothing that the text under it does not.
  }).filter((piece) => piece.words.length);

const linesOfBlocks = (blocks: readonly Block[], place: (n: number) => string): Line[] =>
  blocks.flatMap((block, i): Line[] => {
    const at = { place: place(i + 1), part: i };
    if (block.type === "image") return [];
    if (block.type === "table") return [block.headers, ...block.rows].map((row) => ({ ...at, text: row.map((cell) => cell.replace(/\s+/g, " ").trim()).join(" | "), row: true }));
    return blockText(block).split("\n").map((text) => ({ ...at, text }));
  });

const EDGE = 3;
const MOST_NUMBERS = 6;
const PAGE_NUMBER = /^[-\s]*(?:page\s*\d{1,4}\s*(?:(?:\/|of|de|sur)\s*\d{1,4})?|\d{1,4}\s*(?:\/|of|de|sur)\s*\d{1,4})[-\s]*$/i;
const PAGE_IN_LINE = /(?<![\p{L}\p{N}])(?:page\s*\d{1,4}(?:\s*(?:\/|of|de|sur)\s*\d{1,4})?|\d{1,4}\s*\/\s*\d{1,4}$)/iu;
/** A line at an edge of a page, as it is and with each of its numbers counted from the page: only a page number grows with them. */
function facesOf(line: string, page: number): { face: string; words: string }[] {
  const text = evened(line);
  const numbers = [...text.matchAll(/\d+/g)].slice(0, MOST_NUMBERS);
  const without = (from: number, to: number, put: string): string => text.slice(0, from) + put + text.slice(to);
  return [
    { face: text.toLowerCase(), words: text },
    ...numbers.map(({ 0: number, index }) => ({ face: without(index, index + number.length, `#${Number(number) - page}`).toLowerCase(), words: without(index, index + number.length, "") })),
  ];
}
const linesOf = (page: SourcePage): string[] => page.text.split("\n").map((line) => line.trim()).filter(Boolean);

/** What comes back at the top or at the foot of the pages, but for the number of the page: the headers and the footers. */
export function marginsOf(content: DocContent): Set<string> {
  const seen = new Map<string, number>();
  if (content.kind !== "source") return new Set();
  const pages = content.pages.map((page) => ({ number: page.number, lines: linesOf(page) })).filter(({ lines }) => lines.length);
  // Of two pages, only the first and the last lines say something.
  const edge = pages.length > 2 ? EDGE : 1;
  for (const { number, lines } of pages) {
    for (const line of new Set([...lines.slice(0, edge), ...lines.slice(-edge)].flatMap((one) => facesOf(one, number).map(({ face }) => face)))) seen.set(line, (seen.get(line) ?? 0) + 1);
  }
  // « … and the tenant. », the last words of a sentence, can be alone at the foot of two pages.
  return new Set([...seen].filter(([line, times]) => times >= Math.max(2, pages.length / 2) && !line.endsWith(".")).map(([line]) => line));
}

/** After a stop, a number that starts a line starts an item. Elsewhere it is the end of what was being said: « … pays / 500. ». */
const STOPS = /[.!?:;]["'”’»)\]]*$/;
/** « …, and / (b) the garden »: a letter between brackets is always one. */
const JOINS = /(?:,|\b(?:and|or|et|ou))$/i;
/** A line that ends so goes on in the next one, however short it is. */
const HANGS = /(?:^|[\s'’])(?:the|an?|of|to|in|on|for|with|by|is|are|was|were|and|or|at|from|than|les?|la|l['’]|une?|du|des?|d['’]|à|aux?|en|et|ou|est|sont|pour|par|avec|sur|dans|que|qui)$/i;
const startsItem = (line: string, before: string, short: boolean): boolean => {
  const number = numbering(evened(line));
  return BULLET.test(line) || (number !== "" && (short || STOPS.test(before) || (JOINS.test(before) && number.endsWith(")"))));
};

/** A PDF only has the lines of its pages: they are joined again as they were written. A header is given once, before the text. */
function linesOfPages(pages: readonly SourcePage[], aside: ReadonlySet<string>): { lines: Line[]; margins: Line[] } {
  const out: Line[] = [];
  const margins = new Map<string, Line>();
  let part = -1;
  let open = false;
  let before = "";
  let wide = 0;
  const isMargin = (line: string, at: number, of: number, page: number): boolean => {
    if (at >= EDGE && at < of - EDGE) return false;
    if (PAGE_NUMBER.test(line) || (pages.length > 1 && line === String(page))) return true;
    const found = facesOf(line, page).find(({ face }) => aside.has(face));
    if (!found) return false;
    const bare = evened(line).replace(PAGE_IN_LINE, "");
    const text = (bare === evened(line) ? found.words : bare).replace(/^[\s|,–—·•-]+|[\s|,–—·•-]+$/g, "");
    if (!margins.has(text)) margins.set(text, { text, place: `page ${page}`, part: -1 - margins.size, row: true });
    return true;
  };
  for (const page of pages) {
    const { number } = page;
    const lines = linesOf(page);
    const kept = lines.filter((line, i) => !isMargin(line, i, lines.length, number));
    const widthBefore = wide;
    wide = [...kept].map((line) => line.length).sort((a, b) => a - b)[Math.floor(kept.length * 0.9)] ?? 0;
    kept.forEach((line, i) => {
      const last = out.at(-1);
      const row = line.includes(" | ");
      const short = before.length < (i > 0 ? wide : widthBefore) * 0.7 && !HANGS.test(before);
      const ends = /[:;]$/.test(before) || (short && (/[.!?…]["'”’»)\]]*$/.test(before) || /^[\p{Lu}\d]/u.test(line)));
      // Over the page, only what is clearly cut goes on.
      const goesOn = open && last && !row && !startsItem(line, before, short) && !ends && (i > 0 || (!STOPS.test(before) && (!short || /^\p{Ll}/u.test(line))));
      if (goesOn) {
        if (i === 0) (last.turns ??= []).push({ at: last.text.length, place: `page ${number}` });
        last.text += ` ${line}`;
      } else {
        if (!row || !last?.row) part += 1;
        out.push({ text: line, place: `page ${number}`, part, ...(row ? { row } : {}) });
      }
      open = !row;
      before = line;
    });
  }
  return { lines: out, margins: [...margins.values()] };
}

export interface Read {
  pieces: Piece[];
  /** What is there and cannot be compared. */
  pictures: boolean;
  /** Headers, footers and page numbers were left aside. */
  margins: boolean;
  /** The pages without a word that could be read. */
  silent: number[];
}

/**
 * A version in reading order; null for what is not compared here, a sheet or slides. `aside`: the headers and footers
 * of both versions. `both`: the other one is a PDF as well, so that they can be compared.
 */
export function read(content: DocContent, aside: ReadonlySet<string> = marginsOf(content), both = false): Read | null {
  const of = (lines: Line[], blocks: readonly Block[] = [], more: Partial<Read> = {}): Read =>
    ({ pieces: piecesOf(lines), pictures: blocks.some((block) => block.type === "image"), margins: false, silent: [], ...more });
  const nth = (n: number): string => `paragraph ${n}`;
  switch (content.kind) {
    case "text":
      return of(linesOfBlocks(content.blocks, nth), content.blocks);
    case "source": {
      const { lines, margins } = linesOfPages(content.pages, aside);
      return of(both ? [...margins, ...lines] : lines, [], { margins: !both && margins.length > 0, silent: content.pages.filter((page) => !page.text.trim()).map((page) => page.number) });
    }
    case "email": {
      const { subject, blocks, replyTo } = content.email;
      const own = blocks.some((block) => blockText(block).trim());
      // A message that was received opens as an answer still to write: it is the message that is compared.
      const told = own || !replyTo ? { subject, text: "" } : replyTo;
      const head = [told.subject, ...told.text.split("\n")].map((text, i): Line => ({ text, place: "email", part: -1 - i }));
      return of([...head, ...linesOfBlocks(blocks, nth)], blocks);
    }
    default:
      return null;
  }
}
