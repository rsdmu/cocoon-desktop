import { blocksToMarkdown, blockText, type Block, type CanvasDoc } from "@cocoon/shared";
import { fence, numberSources } from "./context.js";
import { dropMarks, isPreamble } from "./draft.js";
import { fold, tokens, words } from "./language.js";
import { blocksOf, stripMarks } from "./markdown.js";
import type { Material } from "./material.js";
import { generate, history, roomFor, system, type Run } from "./run.js";
import type { Edit } from "./sheets.js";
import { orderIn, voiceOf } from "./voice.js";
import { STEP } from "./words.js";

/**
 * A short email or letter is written again whole, and code finds what is new. The model then sees the
 * subject, the greeting and the last words, so that an added line stands above the signature and not under it.
 */

/** Longer than this, writing it all again takes too long: the model says what changes, line by line. */
const SHORT = 700;

const SUBJECT = /^\W*(?:subject(?: line)?|objet|sujet)\W*?\s*:\W*\s*(.*)$/i;
const REFUSES = /^(?:(?:i'm |i am )?sorry\b|i (?:can't|cannot|won't|am unable|am not able)|i'm (?:unable|not able)|(?:je suis )?desolee?\b|je ne (?:peux|puis|suis) pas)/;
const LOOK = /\b(?:bold|italics?|gras|italique)\b/;
/** « Dear Ana, », « Warmly, »: the one of after takes the place of the one of before. */
const GREETS = /^.{2,40},$/;
const TABLE = /\b(?:tables?|tableaux?|rows?|columns?|lignes?|colonnes?)\b/;

/** The same words, whatever the apostrophes, the spaces and the marks. */
const said = (block: Block): string => blockText(block).normalize("NFC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
const inFull = (block: Block): string => blocksToMarkdown([block]).replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

function alike(a: Block, b: Block): number {
  if ((a.type === "table") !== (b.type === "table")) return -1;
  const left = words(blockText(a));
  const right = words(blockText(b));
  const free = [...right];
  let same = 0;
  for (const word of left) {
    const at = free.indexOf(word);
    if (at < 0) continue;
    free.splice(at, 1);
    same += 1;
  }
  return Math.max((2 * same) / Math.max(1, left.length + right.length), GREETS.test(said(a)) && GREETS.test(said(b)) ? 0.5 : 0);
}

/** Which old block each new one is, in order: the pairs that have the most words in common. */
function paired(old: Block[], fresh: Block[]): Array<[number, number]> {
  const best = Array.from({ length: old.length + 1 }, () => new Array<number>(fresh.length + 1).fill(0));
  const worth = old.map((a) => fresh.map((b) => alike(a, b)));
  for (let i = old.length - 1; i >= 0; i -= 1) {
    for (let j = fresh.length - 1; j >= 0; j -= 1) best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, worth[i]![j]! + best[i + 1]![j + 1]!);
  }
  const pairs: Array<[number, number]> = [];
  for (let i = 0, j = 0; i < old.length && j < fresh.length; ) {
    if (worth[i]![j]! > 0 && best[i]![j] === worth[i]![j]! + best[i + 1]![j + 1]!) pairs.push([i++, j++]);
    else if (best[i]![j] === best[i + 1]![j]) i += 1;
    else j += 1;
  }
  return pairs;
}

const changed = (old: Block, fresh: Block, look: boolean): Edit[] => {
  if (said(old) === said(fresh) && !(look && inFull(old) !== inFull(fresh))) return [];
  const block = old.type === "table" || old.type !== fresh.type || !("runs" in fresh) ? { ...fresh, id: old.id } : { ...old, runs: fresh.runs, author: "cocoon" as const };
  return [{ op: { op: "replace_block", blockId: old.id, block } }];
};

/** From the old text to the new one, one change for each paragraph that is not the same. */
export function differences(old: Block[], fresh: Block[], request = ""): Edit[] {
  const asked = fold(request);
  const edits: Edit[] = [];
  let after: string | null = null;
  const between = (gone: Block[], added: Block[]) => {
    // A paragraph written anew takes the place of the one that stood there.
    while (gone.length && added.length && (gone[0]!.type === "table") === (added[0]!.type === "table")) {
      const block = gone.shift()!;
      edits.push(...changed(block, added.shift()!, true));
      after = block.id;
    }
    for (const block of gone) {
      if (block.type !== "table" || TABLE.test(asked)) edits.push({ op: { op: "delete_block", blockId: block.id } });
      else after = block.id;
    }
    for (const block of added) {
      edits.push({ op: { op: "insert_block", afterId: after, block } });
      after = block.id;
    }
  };
  let [i, j] = [0, 0];
  for (const [a, b] of [...paired(old, fresh), [old.length, fresh.length] as const]) {
    between(old.slice(i, a), fresh.slice(j, b));
    if (a < old.length) {
      edits.push(...changed(old[a]!, fresh[b]!, LOOK.test(asked)));
      after = old[a]!.id;
    }
    [i, j] = [a + 1, b + 1];
  }
  return edits;
}

/** The changes to propose, or null when this text is not for this way: too long, with an image, or cut before its end. */
export async function editWhole(run: Run, doc: CanvasDoc, blocks: Block[], material: Material): Promise<Edit[] | null> {
  const email = doc.content.kind === "email" ? doc.content.email : null;
  const old = blocks.filter((block) => blockText(block).trim());
  const voice = voiceOf(run, "again");
  const format = voice.translates ? (email ? "emailTranslation" : "translation") : email ? "emailAgain" : "again";
  const text = `${email ? `${voice.locale === "fr" ? "Objet : " : "Subject: "}${email.subject}\n\n` : ""}${blocksToMarkdown(old)}`;
  if (!old.length || blocks.some((block) => block.type === "image") || tokens(text) > SHORT) return null;
  const step = run.live.step("write", STEP.editing(doc.title));
  const systemText = system(run, format, voice);
  const past = history(run);
  const numbered = numberSources(material.sources, run.request, roomFor(systemText, run.request, text, ...past.map((turn) => turn.content)));
  const full = await generate(run, systemText, [...past, { role: "user", content: orderIn(run, voice, [numbered.prompt, fence(doc.title, text)]) }]);
  const fresh = blocksOf(full).map(dropMarks).filter((block) => blockText(block).trim());
  while (fresh.length && isPreamble(blockText(fresh[0]!))) fresh.shift();
  const named = SUBJECT.exec(fresh[0] ? blockText(fresh[0]) : "");
  if (email && named) fresh.shift();
  // « I can't sign it for him »: about the work, and no letter.
  const talk = REFUSES.test(fold(fresh[0] ? blockText(fresh[0]) : "").replace(/’/g, "'")) && !REFUSES.test(fold(blockText(old[0]!)).replace(/’/g, "'"));
  const usable = !run.cut && !talk && fresh.length > 0;
  run.live.mark(step, usable ? "done" : "failed");
  if (!usable) return null;
  // The subject that the request gives word for word is in `run.also` already.
  const subject = email && named && !run.also ? stripMarks(named[1]!).replace(/\*+$/, "").trim().slice(0, 200) : "";
  return [
    ...(subject ? [{ op: { op: "set_email" as const, subject } }] : []),
    ...differences(old, fresh, run.request),
  ];
}
