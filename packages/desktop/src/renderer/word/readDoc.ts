import type { Block, TextRun } from "@cocoon/shared";
import type { WordContext, WordParagraph, WordTable } from "./office.js";

export const MAX_PARAGRAPHS = 2000;

/** What the installed Word can do: `ids` is WordApi 1.6, `review` is WordApi 1.4. */
export interface Abilities {
  ids: boolean;
  review: boolean;
}

/** One block and the thing of Word it came from, valid inside the same `Word.run`. */
export type Place =
  | { block: Block; text: string; paragraph: WordParagraph; table: null; keys: string[] }
  | { block: Block; text: string; paragraph: WordParagraph; table: WordTable; keys: string[] };

export interface ReadResult {
  places: Place[];
  /** The document is longer than what was read. */
  cut: boolean;
}

/** Same words, whatever the spaces: Word writes its own (no-break, tab, end of cell). */
export function plain(text: string): string {
  return text.replace(/[\s\u00a0\u202f\u0007|]+/g, " ").trim();
}

function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** Without ids in Word: the words and their rank among equals, so a line added above changes nothing. */
function namer(): (text: string) => string {
  const seen = new Map<string, number>();
  return (text) => {
    const key = hash(text);
    const rank = (seen.get(key) ?? 0) + 1;
    seen.set(key, rank);
    return `w_${key}_${rank}`;
  };
}

function runsOf(paragraph: WordParagraph, text: string): TextRun[] {
  const run: TextRun = { text };
  // Null means « mixed »: it stays in Word and is not described here.
  if (paragraph.font.bold === true) run.bold = true;
  if (paragraph.font.italic === true) run.italic = true;
  if (paragraph.font.underline && !["None", "Mixed"].includes(paragraph.font.underline)) run.underline = true;
  return [run];
}

function paragraphBlock(paragraph: WordParagraph, id: string, text: string): Block {
  const author = "source" as const;
  const runs = runsOf(paragraph, text);
  const heading = /^Heading([1-9])$/.exec(paragraph.styleBuiltIn);
  if (heading || paragraph.styleBuiltIn === "Title") {
    return { id, type: "heading", level: Math.min(3, Number(heading?.[1] ?? 1)) as 1 | 2 | 3, runs, author };
  }
  if (paragraph.isListItem && !paragraph.listItemOrNullObject.isNullObject) {
    const { level, listString } = paragraph.listItemOrNullObject;
    return { id, type: "list_item", ordered: /[0-9a-z]+[.)\-°]/i.test(listString), indent: Math.max(0, level), runs, author };
  }
  const list = /^List(Bullet|Number)([2-5])?$/.exec(paragraph.styleBuiltIn);
  if (list) return { id, type: "list_item", ordered: list[1] === "Number", indent: Number(list[2] ?? 1) - 1, runs, author };
  if (/^(Intense)?Quote$/.test(paragraph.styleBuiltIn)) return { id, type: "quote", runs, author };
  const align = paragraph.alignment === "Centered" ? "center" : paragraph.alignment === "Right" ? "right" : undefined;
  return { id, type: "paragraph", runs, author, ...(align ? { align } : {}) };
}

/** Reads the body in two round trips. Empty paragraphs are left out: there is nothing to say of them. */
export async function readDocument(context: WordContext, can: Abilities): Promise<ReadResult> {
  const { paragraphs, tables } = context.document.body;
  const fields = [
    "text", "style", "styleBuiltIn", "alignment", "isListItem", "tableNestingLevel",
    "font/bold", "font/italic", "font/underline", "listItemOrNullObject/level", "listItemOrNullObject/listString",
  ];
  if (can.ids) fields.push("uniqueLocalId");
  paragraphs.load({ select: fields.join(","), top: MAX_PARAGRAPHS + 1 });
  tables.load({ select: "values,nestingLevel,headerRowCount" });
  await context.sync();

  const cut = paragraphs.items.length > MAX_PARAGRAPHS;
  const items = paragraphs.items.slice(0, MAX_PARAGRAPHS);
  // With changes tracked, `text` can still hold what was struck out: ask for the words as they stand.
  const reviewed = can.review ? items.map((p) => (p.text && p.tableNestingLevel === 0 ? p.getReviewedText("Current") : null)) : [];
  if (reviewed.some(Boolean)) await context.sync();

  const top = tables.items.filter((table) => table.nestingLevel === 1);
  const name = namer();
  const places: Place[] = [];
  let tableAt = -1;
  let inTable = false;
  items.forEach((paragraph, index) => {
    if (paragraph.tableNestingLevel > 0) {
      if (!inTable) {
        inTable = true;
        tableAt += 1;
        const table = top[tableAt];
        if (table) places.push(tablePlace(table, paragraph, can, name));
      } else if (top[tableAt] && can.ids) {
        places.at(-1)?.keys.push(paragraph.uniqueLocalId);
      }
      return;
    }
    inTable = false;
    const text = (reviewed[index]?.value ?? paragraph.text).replace(/[\r\n]+$/, "");
    if (!text.trim()) return;
    const id = can.ids ? paragraph.uniqueLocalId : name(text);
    places.push({ block: paragraphBlock(paragraph, id, text), text, paragraph, table: null, keys: [id] });
  });
  return { places, cut };
}

function tablePlace(table: WordTable, first: WordParagraph, can: Abilities, name: (text: string) => string): Place {
  const [headers = [], ...rows] = table.values;
  const text = table.values.map((row) => row.join(" | ")).join("\n");
  const id = can.ids ? `t_${first.uniqueLocalId}` : name(text);
  return {
    block: { id, type: "table", headers, rows, author: "source" },
    text,
    paragraph: first,
    table,
    keys: can.ids ? [first.uniqueLocalId] : [id],
  };
}
