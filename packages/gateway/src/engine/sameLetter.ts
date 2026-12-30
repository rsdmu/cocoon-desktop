import { askedLanguage } from "@cocoon/harness";
import { applyDocOps, blockText, type Block } from "@cocoon/shared";
import { words } from "./language.js";
import type { Edit } from "./sheets.js";

/** « It's too long, one page at most, and keep our four requests »: every passage can be shorter. */
const TOO_LONG = /\b(?:too long|shorter|shorten|condense|(?:one|half a|a single) page|(?:half|a third of) the length|trop long\w*|plus court\w*|raccourci\w*|condense\w*|(?:une(?: seule)?|une demi-?) page|de moitie)\b/;
const MANNER = "(?:warm|friendly|kind|firm|strict|polite|courteous|formal|casual|relaxed|simple|plain|clear|professional|soft|gentle|direct|concise|brief|lively|personal|neutral|serious|enthusiastic|chaleureu\\w*|ami\\w*|gentil\\w*|ferme|strict\\w*|poli\\w*|courtois\\w*|formel\\w*|familier\\w*|detendu\\w*|simples?|clair\\w*|professionnel\\w*|dou(?:x|ce)|direct\\w*|concis\\w*|bref|breve|vivant\\w*|personnel\\w*|neutre|serieu\\w*)";
/** How it is said, and not what. */
const ON_MANNER = new RegExp(
  `\\b(?:warmer|friendlier|kinder|firmer|stricter|politer|simpler|plainer|clearer|softer|gentler|livelier|briefer|tighter|longer|soften|tighten|simplify|lengthen|rewrite|rephrase|reword|polish|improve|simplifie\\w*|adouci\\w*|allonge\\w*|resserre\\w*|reformule\\w*|reecri\\w*|ameliore\\w*|rechauffe\\w*)\\b` +
    `|\\b(?:more|less|too|very|plus|moins|trop|tres|assez) (?:\\w+ )?${MANNER}\\b|\\b(?:make|sound|sounds|keep|rends?|rendez|soi[st]|soyez) (?:(?:it|this|me|us|la|le|les|-la|-le|ca|the \\w+) ?)?${MANNER}\\b|\\brend\\w*-l[ea]s? ${MANNER}\\b|\\bin an? (?:\\w+ )?tone\\b|\\b(?:d'|sur )un ton\\b`,
);
const DONE_AS_IT_IS = /\b(?:correct\w*|proofread\w*|fix\w*|spelling|typos?|corrige\w*|fautes?|orthographe|translat\w*|tradui\w*|traduction)\b/;
/** « A clearer subject », « un titre plus court »: one line, and not the letter. */
const ONE_LINE = /\b(?:subject|title|heading|headline|objet|titre|en-tete)\b/;
const MAY_STAY = /\b(?:if (?:not|needed|necessary|need be|it (?:is|needs))|si (?:besoin|necessaire|non|ce n'est|c'est)|au besoin)\b/;
/**
 * « Make it friendlier » is not done when the same letter comes back. « Put the date at the top » may be: it was there.
 * Only what is asked of the manner or the length is asked again.
 */
export function wantsAnother(request: string): boolean {
  const asked = request.replace(/[«“"][^«»“”"]*[»”"]/g, " ");
  return (TOO_LONG.test(asked) || ON_MANNER.test(asked)) && !DONE_AS_IT_IS.test(asked) && !ONE_LINE.test(asked) && askedLanguage(request) === null && !MAY_STAY.test(asked);
}

export const asksShorter = (request: string): boolean => TOO_LONG.test(request.replace(/[«“"][^«»“”"]*[»”"]/g, " "));

const count = (blocks: Block[]): string[] => blocks.flatMap((block) => words(blockText(block)));
/** The text that these changes would make. The subject of an email is no part of its length. */
const after = (blocks: Block[], edits: Edit[]): Block[] => {
  const content = applyDocOps({ kind: "text", blocks }, edits.map(({ op }) => op).filter(({ op }) => op.endsWith("_block")));
  return content.kind === "text" ? content.blocks : blocks;
};

/**
 * Whether the letter that these changes would make is the one that was there: no shorter when that was asked, or the
 * same words in the same order, with two paragraphs joined or its title put on top.
 */
export function isSameLetter(blocks: Block[], edits: Edit[], request: string, title: string): boolean {
  const [old, fresh] = [count(blocks), count(after(blocks, edits))];
  if (asksShorter(request)) return fresh.length >= old.length;
  const named = words(title).join(" ");
  const [was, is] = [old.join(" "), fresh.join(" ")];
  return is === was || is === `${named} ${was}`;
}

/**
 * What a passage asked for alone may become: fewer words when that was asked, and never the rest of the letter, which a
 * model that gave it back once may give back again.
 */
export function ofItsOwn(blocks: Block[], block: Block, edits: Edit[], shorter: boolean): Edit[] {
  const [old, fresh] = [count([block]), count(after([block], edits))];
  const said = ` ${fresh.join(" ")} `;
  const others = blocks.some((one) => one.id !== block.id && count([one]).length > 3 && said.includes(` ${count([one]).join(" ")} `));
  // « Subject : The visit » and « Subject: The visit » are the same words.
  return others || fresh.join(" ") === old.join(" ") || (shorter && fresh.length >= old.length) ? [] : edits;
}
