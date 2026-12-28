import { blockText, cellText, pagesNow, type Block, type Citation, type DocContent, type LocaleCode } from "@cocoon/shared";
import { clip } from "../language.js";
import { blanksIn } from "./blanks.js";
import { topOfCv } from "./cv.js";
import { isHeading } from "./fields.js";
import { follow, isCard, isName, isTheirs, type Met, type Person, personNamed } from "./about.js";
import { type Asked, askedBy, fits, isAddress, isDate, isLastName, isOwn, ofBirth } from "./labels.js";
import { ofTheSame, roleOf } from "./whom.js";

/** Something a file or the request says of someone: « Phone: 514 555-0199 ». */
export interface Fact extends Asked {
  label: string;
  value: string;
  /** The title it stands under. */
  part: string;
  /** Null when the person said it in the request. */
  source: Citation | null;
  /** The person of the file it is about, when one is named. */
  who?: Person;
  /** « Phone 2 »; `ofPerson`: « Child 2: Léo ». */
  nth?: number;
  ofPerson?: true;
}

interface Line {
  /** Null: words on one line. */
  cells: string[] | null;
  text: string;
  place: string;
  /** How high a heading is. */
  title?: number;
  /** The first line of a table. */
  top?: boolean;
}

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const ofBlocks = (blocks: readonly Block[]): Line[] =>
  blocks.flatMap((block, i): Line[] => {
    const place = `paragraph ${i + 1}`;
    if (block.type === "image") return [];
    if (block.type === "table") return [block.headers, ...block.rows].map((cells, row) => ({ cells, text: cells.map(oneLine).join(" | "), place, top: row === 0 }));
    return blockText(block).split("\n").map((text) => ({ cells: null, text, place, title: block.type === "heading" ? block.level ?? 1 : undefined }));
  });

export function linesOf(content: DocContent, locale: LocaleCode): Line[] {
  switch (content.kind) {
    case "text": return ofBlocks(content.blocks);
    case "email": {
      const { blocks, replyTo } = content.email;
      return [...(replyTo?.text ?? "").split("\n").map((text): Line => ({ cells: null, text, place: "email" })), ...ofBlocks(blocks)];
    }
    case "source": {
      const answered = (content.fields ?? []).filter(({ type, value }) => value.trim() && type !== "check" && type !== "signature");
      // A form that was filled in says its answers by itself: the words of its page may only be the questions.
      if (answered.length > 1) return answered.flatMap(({ label, value, part = "", page }, i): Line[] => {
        const place = `page ${page}`;
        const title = part && part !== answered[i - 1]?.part ? [{ cells: null, text: part, place, title: 2 }] : [];
        return [...title, { cells: [label, value], text: `${label}: ${value}`, place }];
      });
      return pagesNow(content).flatMap((page) => page.text.split("\n").map((text): Line => ({ cells: text.includes(" | ") ? text.split(" | ") : null, text, place: `page ${page.number}` })));
    }
    case "sheet": return content.sheets.flatMap((sheet) => sheet.rows.slice(0, 2000).map((row, r): Line => {
      const cells = row.map((cell) => cellText(cell, locale));
      return { cells, text: cells.filter(Boolean).join(" | "), place: `${sheet.name}!A${r + 1}`, top: r === 0 };
    }));
    default: return [];
  }
}

/** Two things on one line are parted by a tab, some spaces, a bar or a bullet. */
const PARTED = /\t+| {3,}|\u00a0{3,}| \| | [•·] /;
const PAIR = /^([^:]{1,80}?)[ \u00a0\u202f]?:[ \t\u00a0\u202f]*(\S.*)$/;
/** « Tel. 514 555-0199 »: no colon, but a value that can be nothing else. */
const CLOSE = /^([\p{L}.' -]{1,30}?)[.]?[ \u00a0]+([+(\d][\d\s().+-]{6,24}|\S+@\S+)$/u;

function pairsIn(text: string): Array<[string, string]> {
  return text.split(PARTED).flatMap((piece): Array<[string, string]> => {
    const said = piece.trim().replace(/^[•·–-]\s+/, "");
    const pair = PAIR.exec(said);
    if (pair) return [[pair[1]!, pair[2]!]];
    const close = CLOSE.exec(said);
    return close && askedBy(close[1]!)?.known ? [[close[1]!, close[2]!]] : [];
  });
}

const known = (text: string): boolean => askedBy(text)?.known ?? false;

/** The labels and values of a row: « Phone | 514 555-0199 », or what its headings say. */
function pairsOf(cells: readonly string[], heads: readonly string[] | null, alone: boolean): Array<[string, string]> {
  const said = cells.flatMap((cell, i): Array<[string, string]> => {
    const own = pairsIn(cell.replace(/\n/g, "\t"));
    const next = cells.slice(i + 1).find((one) => one.trim());
    const takes = cells.length === 2 ? i === 0 : known(cell) || /:\s*$/.test(cell);
    return own.length ? own : cell.trim() && takes && next && !known(next) ? [[cell, next]] : [];
  });
  const [first = "", ...rest] = cells;
  const headed = heads && cells.length > 2 ? rest.flatMap((cell, i): Array<[string, string]> => (cell.trim() && heads[i + 1]?.trim() && first.trim() ? [[`${heads[i + 1]!} ${first}`, cell]] : [])) : [];
  // One row under its headings is about one person.
  const single = heads && alone ? cells.flatMap((cell, i): Array<[string, string]> => (cell.trim() && heads[i]?.trim() ? [[heads[i]!, cell]] : [])) : [];
  return [...said, ...headed, ...single];
}

/** « Name | Phone » over what it says; « Name | Marie » is no heading. */
const isHead = (cells: readonly string[]): boolean => (cells.length === 2 ? cells.every(known) : isHeading(cells));

function factOf({ asked, nth, ofPerson }: Met, label: string, value: string, part: string, source: Citation | null): Fact[] {
  const words = oneLine(value).replace(/[;,]$/, "");
  if (!asked || !words || isDate(label) || blanksIn(words).length || /[\u2610-\u2612]/.test(words) || !fits(asked.key, words)) return [];
  return [{ ...asked, label: oneLine(label), value: words, part, source, ...(nth ? { nth } : {}), ...(ofPerson ? { ofPerson } : {}) }];
}

/** All that a file says as a label and its value. Nothing is read between the lines. */
export function factsIn(content: DocContent, base: { sourcePath: string; fileName: string }, locale: LocaleCode): Fact[] {
  const lines = linesOf(content, locale);
  let part = "";
  // « Work experience », then « Clerk, City Hall »: the second is still about the first.
  let about = { title: "", level: 0 };
  const under = (title: string, level: number): void => {
    part = title;
    // « Health » and « Mailing address » are still about the same person; « Pine Plumbing » may not be.
    if (!ofTheSame(title) && !isAddress(title)) who = isOwn(title) || roleOf(title) === "employer" ? first : null;
    // « 12 Elm Street », under « Emergency contact: Luc Roy », is no title: what follows is still about Luc.
    if (level || roleOf(title) || isOwn(title)) order.start();
    if (roleOf(title) || isOwn(title) || (level && level <= about.level)) about = { title, level: level || about.level };
  };
  const cv = topOfCv(lines, base);
  const order = follow();
  // Whose lines these are: the last one named, until a title or a sentence comes between.
  let first: Person | null = cv ? { ...(cv.facts[0]?.key === "name" ? { full: cv.facts[0].value } : {}) } : null;
  let who = first;
  /** Said beside no name, after one was named. */
  const apart = new Set<Fact>();
  let paired = 0;
  const told = (pairs: ReadonlyArray<[string, string]>, source: Citation): Fact[] => {
    paired += pairs.length ? 1 : 0;
    // « Town », under « Place of birth », is not where one lives.
    const title = ofBirth(part) && about.title !== part ? [about.title, part].filter(Boolean).join(". ") : about.title;
    return pairs.flatMap(([label, value]) => factOf(order.meet(label, title, part, value), label, value, part, source)).map((fact) => {
      if (!fact.role && isName(fact)) who = personNamed(who, fact);
      first ??= who;
      if (first && !who) apart.add(fact);
      return who ? { ...fact, who } : fact;
    });
  };
  let heads: string[] | null = null;
  let headsAt = -1;
  const facts = lines.flatMap((line, i): Fact[] => {
    const { cells, text, place } = line;
    if (!text.trim()) return [];
    const source: Citation = { ...base, location: place, excerpt: clip(oneLine(text), 280) };
    if (cells && cells.filter((cell) => cell.trim()).length > 1) {
      if (line.top) heads = null;
      if (isHead(cells) && (line.top || !cells[0]!.trim())) {
        [heads, headsAt] = [[...cells], i];
        return [];
      }
      // One row under its headings; a list of people has more, and is about none of them.
      const after = lines[i + 1];
      const alone = headsAt === i - 1 && (!after?.cells || !!after.top || !after.text.trim());
      return told(pairsOf(cells, heads, alone), source);
    }
    const words = cells ? cells.join(" ") : text;
    const pairs = pairsIn(words);
    // « Emergency contact », « Mother: »: what comes under it is about them.
    if (line.title || (!pairs.length && oneLine(words).length <= 60 && !/[.!?,;]\s*$/.test(words))) under(oneLine(words).replace(/\s*:$/, ""), line.title ?? 0);
    else if (!pairs.length) who = null;
    // All that stands above the first part of a CV is about who wrote it.
    if (cv && i < cv.until) who = first;
    return told(pairs, source);
  });
  // Before any name, a phone is the person's in their own notes, not in a letter nor on an invoice.
  const card = !cv && isCard(lines.map(({ text }) => text), paired);
  const theirs = facts.filter((fact) => fact.role || !isTheirs(fact) || fact.who || (card && !apart.has(fact)));
  const whose = ({ role, part: title }: Fact): string => `${role}\n${title}`;
  const firsts = new Set(theirs.filter((fact) => fact.key === "first name").map(whose));
  const top = (cv?.facts ?? []).map((fact): Fact => ({ ...fact, who: first! }));
  return [...theirs, ...top].map((fact) => (firsts.has(whose(fact)) && isLastName(fact.key, fact.label) ? { ...fact, key: "last name" } : fact));
}

const STOP = "(?=\\s*(?:[;\\n!?]|\\.(?:\\s|$)|,? (?:and|et) (?:my|our|mon|ma|mes|notre|nos)\\b|$))";
const MINE = [
  new RegExp(`(?<![\\p{L}'])(?:my|our) ([\\p{L}' -]{2,50}?) (?:is|are) (?:called |named )?(\\S.{0,200}?)${STOP}`, "giu"),
  new RegExp(`(?<![\\p{L}'])(?:mon|ma|mes|notre|nos) ([\\p{L}'’ -]{2,50}?) (?:est|sont|s['’]appelle(?:nt)?) (\\S.{0,200}?)${STOP}`, "giu"),
];
const CALLED = new RegExp(`(?<![\\p{L}'])(?:i am called|je m['’]appelle|call me) (\\S.{0,80}?)${STOP}`, "giu");

/** What the person says of themselves in the request: « my phone is 514 555-0199 », « Phone: 514 555-0199 ». */
export function factsSaid(request: string): Fact[] {
  const said = MINE.flatMap((form) => [...request.matchAll(form)].map((match): [string, string] => [match[1]!, match[2]!]));
  const names = [...request.matchAll(CALLED)].map((match): [string, string] => ["name", match[1]!]);
  const lines = request.split(/\n|(?<=[.!?;])\s+|,\s+(?=\p{L}[\p{L} ]{1,30}\s?:\s)/u).flatMap((line) => pairsIn(line.replace(/[.;]$/, "")));
  // « My wife is …, and my phone is … »: each says whose it is. The lines follow each other, as in a file.
  const alone = [...said, ...names].flatMap(([label, value]) => factOf(follow().meet(label, ""), label, value, "", null));
  const after = follow();
  return [...alone, ...lines.flatMap(([label, value]) => factOf(after.meet(label, ""), label, value, "", null))];
}
