import { blockText, newId, runsOf, type Block, type CanvasDoc, type DocOp, type EmailContent, type Selection, type Slide } from "@cocoon/shared";
import { choose, fence, numberSources } from "./context.js";
import { DeckReader, asksNotes } from "./deck.js";
import { beforeOf, deckEdits, deckLines, drawingsGone, slideEdits, wantsWithout } from "./deckChange.js";
import { isPreamble, textOf } from "./draft.js";
import { besidesEnsuring } from "./ensure.js";
import { onlyNew } from "./givenBack.js";
import { familyOf, giveAnswer, sayDoubts, viaHarness, writesAgain } from "./harness.js";
import { aboveLastWords, aboveTheClosing, ofItself } from "./itself.js";
import { decideJob, editShape, plain, someSlides, wholeDeck } from "./intent.js";
import { kept, type Kept } from "./kept.js";
import { clip, fold, tokens, words } from "./language.js";
import { blocksOf, cellsOf, replaceRange, stripMarks } from "./markdown.js";
import { addressesIn } from "./addresses.js";
import { docSource, gather, type Material } from "./material.js";
import { saidOf } from "./orders.js";
import { LineProtocol, parseLine, type Directive } from "./protocol.js";
import { check, generate, history, roomFor, saidByThem, sayNothing, system, wholeOnes, type Run } from "./run.js";
import { dollarsIn, numbersIn, type Edit } from "./sheets.js";
import { asksOfSound, isSameLetter, ofItsOwn } from "./sameLetter.js";
import { saidOnce } from "./saidOnce.js";
import { asksOnlySubject, subjectIn } from "./subject.js";
import { withoutTopic } from "./topic.js";
import { takeIn } from "./waiting.js";
import { orderIn, voiceOf } from "./voice.js";
import { editWhole } from "./whole.js";
import { SAY, STEP } from "./words.js";

const CHUNK_TOKENS = 700;
const CHUNK_BLOCKS = 10;
const MAX_CHUNKS = 40;

/** Puts the changes in front of the person. Nothing in the document moves until they accept. */
export function propose(run: Run, doc: CanvasDoc, found: Edit[], notes: string[] = []): void {
  check(run);
  const edits = [...(run.also?.edits ?? []), ...found];
  const set = edits.length
    ? run.deps.docs.propose({ docId: doc.id, sessionId: run.session.id, messageId: run.live.message.id, summary: clip((run.also?.asked ?? run.request).replace(/\s+/g, " ").trim(), 160), ...takeIn(run, doc.id, edits) })
    : null;
  run.live.about(doc.id);
  const count = set?.changes.length ?? 0;
  if (set && count) {
    run.live.message.changeSetId = set.id;
    run.live.note(run.waiting ? SAY.proposedWith(run.locale, String(count)) : count === 1 ? SAY.proposedOne(run.locale) : SAY.proposed(run.locale, String(count)));
  } else if (run.cut) sayNothing(run);
  else if (edits.length && run.waiting) run.live.note(SAY.asBefore(run.locale));
  else if (!notes.length) run.live.note(SAY.noChange(run.locale));
  if (!count) run.wrote = false;
  else if (run.also && !found.length) run.live.note(SAY.onlySubject(run.locale));
  for (const note of notes) run.live.note(note);
}

/** What a model wrote, once its figures, dates and names are compared with those of the text. */
function compared(run: Run, doc: CanvasDoc, blocks: Block[], found: Edit[], material: Material): Kept {
  const { letterhead } = run.settings;
  const translating = TRANSLATE.test(plain(run.request)) || voiceOf(run, "again").translates === true;
  const given = [doc.title, doc.content.kind === "email" ? doc.content.email.subject : "", letterhead.name, letterhead.signature, ...(run.told ?? []), ...history(run).map(({ content }) => content), ...material.sources.flatMap(({ passages }) => passages.map(({ text }) => text))];
  const asked = run.input.text || run.request;
  const keep = (edits: Edit[]): Kept => kept(blocks, edits, { request: asked, given, shape: editShape(asked), translating, locale: run.locale });
  const once = selected(blocks, run.input.selection).length ? found : saidOnce(blocks, found, plain(asked));
  const merged = keep(once);
  // What may not take the place of a sentence may still be added.
  const safe = once !== found && merged.refused.length ? keep(found) : merged;
  return { ...safe, edits: aboveLastWords(blocks, safe.edits, asked), notes: [...material.problems, ...safe.notes] };
}

const blocksIn = (doc: CanvasDoc): Block[] => (doc.content.kind === "text" ? doc.content.blocks : doc.content.kind === "email" ? doc.content.email.blocks : []);

/** The answer of a model that was asked for one passage: no quotes, no « Here it is: », no id. */
function cleanPassage(raw: string): string {
  let text = raw.replace(/^\s*```\w*\n?|\n?```\s*$/g, "").trim();
  const first = text.split("\n").findIndex((l) => parseLine(l)?.act === "replace");
  if (first >= 0) {
    const parser = new LineProtocol();
    const act = [...parser.push(text).acts, ...parser.end().acts].find((a) => a.act === "replace");
    if (act?.act === "replace") text = act.text.trim();
  }
  const lines = text.split("\n");
  if (lines.length > 1 && isPreamble(lines[0]!)) text = lines.slice(1).join("\n").trim();
  const within = text.length > 1 && /^["“«]/.test(text) && /["”»]$/.test(text) ? text.slice(1, -1) : null;
  return within !== null && !/["“”«»]/.test(within) ? within.trim() : text;
}

/** New words in the place of a block: it stays the kind of block it was. */
function rewritten(block: Block, text: string, part?: string): Edit[] {
  const clean = text.trim();
  if (!clean) return [];
  if (block.type === "image") return [];
  if (block.type === "table") {
    const table = blocksOf(clean).find((b) => b.type === "table");
    const rows = table?.type === "table" ? [table.headers, ...table.rows] : clean.split("\n").filter((l) => l.includes("|")).map(cellsOf);
    const same = rows.length > 0 && rows.every((r) => r.length === block.headers.length);
    return same ? [{ op: { op: "replace_block", blockId: block.id, block: { ...block, headers: rows[0]!, rows: rows.slice(1), author: "cocoon" } } }] : [];
  }
  const own = textOf(block);
  const start = part && part.trim() !== own.trim() ? own.indexOf(part.trim()) : -1;
  if (start >= 0) {
    const runs = replaceRange(block.runs, start, start + part!.trim().length, stripMarks(clean.replace(/\s*\n\s*/g, " ")));
    return [{ op: { op: "replace_block", blockId: block.id, block: { ...block, runs, author: "cocoon" } } }];
  }
  const parts = blocksOf(clean);
  const first = parts[0];
  if (!first) return [];
  const head = "runs" in first ? first.runs : runsOf(blockText(first));
  const edits: Edit[] = [{ op: { op: "replace_block", blockId: block.id, block: { ...block, runs: head, author: "cocoon" } } }];
  let after = block.id;
  for (const next of parts.slice(1)) {
    edits.push({ op: { op: "insert_block", afterId: after, block: next } });
    after = next.id;
  }
  return edits;
}

function inserted(afterId: string | null, text: string): Edit[] {
  let after = afterId;
  return blocksOf(text).filter((b) => !isPreamble(textOf(b) || "-")).map((block) => {
    const op: DocOp = { op: "insert_block", afterId: after, block };
    after = block.id;
    return { op };
  });
}

/** REPLACE / INSERT / DELETE lines → ops on real blocks. An id that does not exist is ignored. */
function blockEdits(blocks: Block[], acts: Directive[]): Edit[] {
  const byId = new Map(blocks.map((b, i) => [`b${i + 1}`, i]));
  const edits: Edit[] = [];
  const seen = new Set<string>();
  for (const act of acts) {
    if (act.act !== "replace" && act.act !== "insert" && act.act !== "delete") continue;
    const index = act.id === "start" || act.id.startsWith("d") ? 0 : act.id === "end" || act.id === "fin" ? blocks.length - 1 : byId.get(act.id);
    const block = index === undefined ? undefined : blocks[index];
    if (act.act === "insert") {
      if (index === undefined) continue;
      const before = act.before || act.id === "start" || act.id.startsWith("d");
      edits.push(...inserted(before ? (blocks[index - 1]?.id ?? null) : (block?.id ?? null), act.text));
      continue;
    }
    if (!block || seen.has(block.id)) continue;
    seen.add(block.id);
    if (act.act === "delete") edits.push({ op: { op: "delete_block", blockId: block.id } });
    else edits.push(...rewritten(block, act.text));
  }
  return edits;
}

/** « Add marie@… in cc »: code does it, word for word. */
function peopleIn(run: Run, email: EmailContent): Edit[] | null {
  const people = addressesIn(run.input.text);
  if (!people.length || !/\b(?:add|put|ajoute[rz]?|mets|mettez)\b/.test(plain(run.input.text))) return null;
  const field = /\bcc\b|\b(?:in|en) cop(?:y|ie)\b/i.test(run.input.text) ? "cc" : "to";
  return [{ op: { op: "set_email", [field]: [...new Set([...email[field], ...people])] } }];
}

/** « Add bo@… in bcc »: an email has no place for a hidden copy until it leaves, and in « To » everyone would see it. */
const asksHidden = (run: Run, doc: CanvasDoc): boolean =>
  doc.content.kind === "email" && addressesIn(run.input.text).length > 0 && /\b(?:bcc|cci|copie (?:cachee|invisible)|(?:blind|hidden) copy)\b/.test(plain(run.input.text));

const FOR_WORDS = /^(?:explain|expli\w*|tell|dis|dites|check|verifie\w*|list|liste\w*|count|compte\w*|compare\w*|summari[sz]e|sum up|resume\w*|find|trouve\w*)\b/;

/** Something is asked that is no change of the text: « is it too long? ». « Hello », « if possible » and thanks ask nothing. */
function asksElse(text: string, doc: CanvasDoc): boolean {
  const one = (sentence: string): boolean => (/\?\s*$/.test(sentence) && words(sentence).length > 2) || FOR_WORDS.test(plain(sentence)) || ["tell", "command"].includes(saidOf(sentence));
  return text.split(/(?<=[.!?;\n])\s*/).filter(Boolean).some(one) || !["answer", "edit_text"].includes(decideJob({ text, doc, attachments: [] }));
}

/**
 * What code changes by itself in an email: its subject, its people. « Make it shorter, and change the subject to Visit »:
 * the subject waits in `run.also`, and the request becomes what is left to do.
 */
function emailFields(run: Run, doc: CanvasDoc): Edit[] | null {
  if (doc.content.kind !== "email") return null;
  const { email } = doc.content;
  const isChange = (text: string): boolean => decideJob({ text, doc, attachments: [] }) === "edit_text";
  const given = subjectIn(run.input.text, email.subject, isChange);
  if (!given) return peopleIn(run, email);
  const edits: Edit[] = [{ op: { op: "set_email", subject: clip(given.subject, 200) } }];
  const text = given.rest.join("\n");
  const more = isChange(text);
  if (run.input.command || !(more || asksElse(text, doc))) return edits;
  run.also = { edits, asked: run.request };
  // A question beside a change: one answer does one of the two, and says so.
  if (!more) return [];
  run.request = text;
  run.input = { ...run.input, text };
  return peopleIn(run, email);
}

const label = (block: Block, i: number): string => {
  const kind = block.type === "heading" ? "(title) " : block.type === "table" ? "(table) " : block.type === "list_item" ? "(list) " : "";
  return `[b${i + 1}] ${kind}${blockText(block)}`;
};

export async function editText(run: Run, doc: CanvasDoc): Promise<void> {
  const blocks = blocksIn(doc);
  if (asksHidden(run, doc)) return run.live.note(SAY.hiddenCopy(run.locale, addressesIn(run.input.text).join(", ")));
  const fields = emailFields(run, doc);
  if (fields) return propose(run, doc, fields);
  const picked = selected(blocks, run.input.selection);
  const shape = editShape(run.input.text || run.request);
  if (shape === "delete" && picked.length) return propose(run, doc, picked.map((i) => ({ op: { op: "delete_block", blockId: blocks[i]!.id } })));

  const material = await gather(run);
  const family = await familyOf(run);
  // What the request says word for word is no work for a model, but Max puts it better.
  const itself = picked.length || family === "glimmer" ? null : ofItself(blocks, run.input.text || run.request);
  if (itself) return propose(run, doc, itself, material.problems);
  const asks = plain(run.input.text);
  let refused: string[] = [];
  let same = false;
  let took = 0;
  if (!picked.length && writesAgain(family, shape === "insert")) {
    const began = Date.now();
    const edits = await editWhole(run, doc, blocks, material);
    took = Date.now() - began;
    const safe = edits && compared(run, doc, blocks, edits, material);
    same = safe !== null && !safe.refused.length && shape !== "insert" && asksOfSound(asks) !== null && isSameLetter(blocks, safe.edits, asks, doc.title);
    // It says all it had to say in as many words: there is nothing to propose, and a second wait gives nothing shorter.
    if (same && asksOfSound(asks) === "length") return propose(run, doc, []);
    if (safe && !same && (safe.edits.length || !safe.refused.length)) return propose(run, doc, safe.edits, safe.notes);
    // Nothing of it can be kept, or « make it friendlier » got the same letter back: the next way asks passage by
    // passage, for those that the model wanted to change when there are some.
    refused = safe?.refused ?? [];
  }
  const written = blocks.flatMap((b, i) => (b.type !== "image" && blockText(b).trim() ? [i] : []));
  if (doc.content.kind === "email" && written.length && (asksOnlySubject(run.input.text) || A_TITLE.test(asks))) return newSubject(run, doc, blocks);
  if (shape === "insert" || !written.length) return addText(run, doc, blocks, picked, material);

  // « Shorter », « warmer » speak of the sentences. A table is read with them when it is named, translated or corrected.
  const asked = plain(run.request);
  const all = TABLE.test(asked) || TRANSLATE.test(asked) || CORRECT.test(asked) ? written : written.filter((i) => blocks[i]!.type !== "table");
  const sentences = refused.length ? all.filter((i) => refused.includes(blocks[i]!.id)) : all;
  const targets = picked.length ? picked : shape === "whole" || written.length === 1 ? (sentences.length ? sentences : written) : [];
  if (await editChecked(run, doc, blocks, targets.length ? targets : written, targets.length === 0, material)) return;
  if (targets.length) return same ? askAgain(run, doc, blocks, targets, material, took) : rewriteAll(run, doc, blocks, targets, picked.length > 0, material);

  // One precise thing in a longer text: the model says where, line by line.
  const step = run.live.step("write", STEP.editing(doc.title));
  const voice = voiceOf(run, "blocks");
  const systemText = system(run, "blocks", voice);
  const past = history(run);
  const lines = blocks.map(label);
  const { keep, cut } = choose(lines, run.request, roomFor(systemText, run.request, ...past.map((t) => t.content)), new Set([0, blocks.length - 1]));
  const full = await generate(run, systemText, [...past, { role: "user", content: orderIn(run, voice, [fence(doc.title, keep.map((i) => lines[i]).join("\n"))]) }]);
  run.live.mark(step, "done");
  const parser = new LineProtocol();
  const acts = wholeOnes(run, [...parser.push(full).acts, ...parser.end().acts]).filter((a) => !("id" in a) || !/^b\d/.test(a.id) || keep.includes(Number(a.id.slice(1)) - 1));
  const safe = acts.filter((a) => !(a.act === "delete" && blocks[Number(a.id.slice(1)) - 1]?.type === "table" && !TABLE.test(asked)));
  const { edits, notes } = compared(run, doc, blocks, blockEdits(blocks, safe), material);
  propose(run, doc, edits, [...notes, ...(cut ? [SAY.leftOut(run.locale, doc.title)] : [])]);
}

const ABOUT_IT = /\s*[—–(-]\s*(?:[^—–(]*[^—–(\p{L}])?(?:as (?:requested|asked)|(?:comme|tel que) demandée?|conforme à la demande|(?:subject(?: line)?|objet(?: conforme)?)(?=[\s.)\]]*$))(?!\p{L})[^—–(]*$/iu;

async function newSubject(run: Run, doc: CanvasDoc, blocks: Block[]): Promise<void> {
  const old = doc.content.kind === "email" ? doc.content.email.subject : "";
  const step = run.live.step("write", STEP.editing(doc.title));
  const body = clip([old, ...blocks.map(blockText)].filter(Boolean).join("\n\n"), 6000);
  const voice = voiceOf(run, "subject");
  const line = cleanPassage(await generate(run, system(run, "subject", voice), [{ role: "user", content: orderIn(run, voice, [fence(doc.title, body)]) }])).split("\n")[0]!;
  run.live.mark(step, "done");
  const own = stripMarks(line).replace(/^(?:subject|objet)\s*:\s*/i, "").trim();
  // « Camp in July — subject as requested »: the end is about the work.
  const end = ABOUT_IT.exec(own)?.[0] ?? "";
  const subject = clip(end && !fold(body).includes(fold(end.replace(/^[^\p{L}]+/u, ""))) ? own.slice(0, -end.length) : own, 200);
  propose(run, doc, subject ? [{ op: { op: "set_email", subject } }] : []);
}

const KIND: Record<string, "heading" | "paragraph" | "list_item" | "quote"> = { heading: "heading", list_item: "list_item", quote: "quote" };

/** The harness rewrites the blocks and checks each one. False: the caller does it with words only. */
async function editChecked(run: Run, doc: CanvasDoc, blocks: Block[], targets: number[], anywhere: boolean, material: Material): Promise<boolean> {
  // Rows of a table keep the older path: a piece is a run of text.
  if (targets.some((i) => blocks[i]!.type === "table")) return false;
  const picked = targets.length === 1 ? run.input.selection?.text.trim() : undefined;
  const part = picked && blockText(blocks[targets[0]!]!).includes(picked) ? picked : undefined;
  const texts = new Map(targets.map((i) => [blocks[i]!.id, part ?? blockText(blocks[i]!)]));
  const outcome = await viaHarness(run, {
    sources: material.sources,
    // « Make sure the letter is polite » names a letter, and asks for none.
    ...(besidesEnsuring(run.request) === null ? {} : { hint: "rewrite" as const }),
    target: {
      blocks: targets.map((i) => ({ id: blocks[i]!.id, text: texts.get(blocks[i]!.id)!, kind: KIND[blocks[i]!.type] ?? "paragraph" })),
      ...(anywhere ? {} : { selected: targets.map((i) => blocks[i]!.id) }),
    },
  });
  if (!outcome) return false;
  if (outcome.kind !== "edit") {
    giveAnswer(run, outcome, material.sources, docSource(doc, run.locale));
    const also = run.also?.edits;
    delete run.also;
    if (also) propose(run, doc, also);
    return true;
  }
  // Another sort of space is no change.
  const bare = (text = ""): string => text.replace(/\s+/g, " ").trim();
  const edits = outcome.pieces.flatMap((piece) => {
    const block = blocks.find((b) => b.id === piece.blockId);
    return block && bare(piece.text) !== bare(texts.get(block.id)) ? rewritten(block, piece.text, part) : [];
  });
  propose(run, doc, edits.length || !anywhere ? edits : withoutTopic(blocks, run.request), material.problems);
  sayDoubts(run, outcome);
  return true;
}

function selected(blocks: Block[], selection: Selection | undefined): number[] {
  if (!selection) return [];
  const ids = new Set(selection.blockIds ?? []);
  const found = blocks.flatMap((b, i) => (ids.has(b.id) && b.type !== "image" ? [i] : []));
  if (found.length || !selection.text.trim()) return found;
  const at = blocks.findIndex((b) => blockText(b).includes(selection.text.trim()));
  return at < 0 ? [] : [at];
}

async function addText(run: Run, doc: CanvasDoc, blocks: Block[], picked: number[], material: Material): Promise<void> {
  const step = run.live.step("write", STEP.editing(doc.title));
  const voice = voiceOf(run, "addition");
  const systemText = system(run, "addition", voice);
  const t = plain(run.input.text || run.request);
  const title = A_TITLE.test(t);
  const start = title || /\b(?:at the (?:start|top|beginning)|au debut|en haut)\b/.test(t);
  // A conclusion goes at the end; « after the first paragraph » is counted, not guessed.
  const near = ordinalIn(t, blocks);
  const after = start ? -1 : picked.length ? picked.at(-1)! : near ?? aboveTheClosing(blocks, t);
  const room = roomFor(systemText, run.request);
  const lines = blocks.map(blockText);
  const kept = choose(lines, run.request, Math.floor(room / 2), new Set([Math.max(0, after)]));
  const numbered = numberSources(material.sources, run.request, Math.floor(room / 2));
  const full = await generate(run, systemText, [{ role: "user", content: orderIn(run, voice, [lines.length ? fence(doc.title, kept.keep.map((i) => lines[i]).join("\n")) : "", numbered.prompt]) }]);
  run.live.mark(step, "done");
  const parser = new LineProtocol();
  const acts = [...parser.push(full).acts, ...parser.end().acts].filter((a) => a.act === "insert");
  const text = cleanPassage(acts.length ? acts.map((a) => ("text" in a ? a.text : "")).join("\n\n") : full).replace(/ ?\[\d{1,3}\]/g, "");
  const add = (found: Edit[]): void => {
    const { edits, notes } = compared(run, doc, blocks, found, material);
    propose(run, doc, edits, notes);
  };
  if (title && text.trim()) return add(inserted(null, `# ${stripMarks(text.trim().split("\n")[0]!.replace(/^#+\s*/, "")).replace(/^(?:title|titre)\s*:\s*/i, "")}`));
  const back = onlyNew(lines, text, run.request);
  // The place it had in the text given back, unless the person said where.
  const place = back?.after != null && !picked.length && near === null ? Math.min(back.after, after) : after;
  const point = back?.text && blocks[place]?.type === "list_item" ? "- " : "";
  add(inserted(blocks[place]?.id ?? null, back ? `${point}${back.text}` : text));
}

const A_TITLE = /^\S+ (?:(?:a|an|the|un|le|me|moi)[ -])*(?:\w+ )?(?:title|titre)\b/;
const ORDINALS: Array<[RegExp, number]> = [[/\b(?:first|premiere?|1st|1er)\b/, 0], [/\b(?:second|deuxieme|2nd|2e)\b/, 1], [/\b(?:third|troisieme|3rd|3e)\b/, 2]];

function ordinalIn(text: string, blocks: Block[]): number | null {
  if (!/\b(?:after|apres|under|sous)\b/.test(text)) return null;
  const found = ORDINALS.find(([pattern]) => pattern.test(text));
  if (!found) return null;
  const paragraphs = blocks.flatMap((b, i) => (b.type === "paragraph" && textOf(b).trim() ? [i] : []));
  return paragraphs[found[1]] ?? null;
}

const TABLE = /\b(?:tables?|tableaux?)\b/;
const CORRECT = /\b(?:correct\w*|proofread\w*|fix\w*|spelling|typos?|corrige\w*|fautes?|orthographe)\b/;
const TRANSLATE = /\b(?:translat\w*|tradui\w*|traduction)\b/;

const BLANK = /^\W*\[[^\]]*\]\W*$/;
/** Alone, « Regards, » or « [to fill in] » says nothing to change: the model talks about it, and its talk would stand in the letter. */
const saysSomething = (block: Block, least: number): boolean => !BLANK.test(blockText(block)) && words(blockText(block)).length >= least;

/** The same thing done to every block, a few at a time: a whole document fits in no small model. */
async function rewriteAll(run: Run, doc: CanvasDoc, blocks: Block[], targets: number[], picked: boolean, material: Material): Promise<void> {
  const step = run.live.step("write", STEP.editing(doc.title));
  const translating = TRANSLATE.test(plain(run.request));
  const named = TABLE.test(plain(run.request));
  const voice = voiceOf(run, "passage");
  const part = targets.length === 1 ? run.input.selection?.text : undefined;
  const chunks: number[][] = [];
  let size = 0;
  for (const i of targets) {
    const cost = tokens(blockText(blocks[i]!));
    if (!chunks.length || size + cost > CHUNK_TOKENS || chunks.at(-1)!.length >= CHUNK_BLOCKS) {
      chunks.push([]);
      size = 0;
    }
    chunks.at(-1)!.push(i);
    size += cost;
  }
  const edits = new Map<number, Edit[]>();
  let lost = false;
  const all = picked || translating || targets.length === 1;
  const one = async (i: number) => {
    const block = blocks[i]!;
    if (!all && !saysSomething(block, CORRECT.test(plain(run.request)) ? 1 : 6)) return;
    const words = part && blockText(block).includes(part.trim()) ? part.trim() : blockText(block);
    const full = await generate(run, system(run, "passage", voice), [{ role: "user", content: orderIn(run, voice, [fence("passage", words)]) }]);
    if (run.cut) lost = true;
    else edits.set(i, rewritten(block, cleanPassage(full), part));
  };
  for (const [n, chunk] of chunks.slice(0, MAX_CHUNKS).entries()) {
    if (chunks.length > 1) run.live.progress(step, `${n + 1} / ${Math.min(chunks.length, MAX_CHUNKS)}`);
    if (chunk.length === 1) {
      await one(chunk[0]!);
      continue;
    }
    const full = await generate(run, system(run, "blocks", voice), [{ role: "user", content: orderIn(run, voice, [fence(doc.title, chunk.map((i) => label(blocks[i]!, i)).join("\n"))]) }]);
    const parser = new LineProtocol();
    const acts = wholeOnes(run, [...parser.push(full).acts, ...parser.end().acts]);
    for (const i of chunk) edits.set(i, blockEdits(blocks, acts.filter((a) => "id" in a && a.id === `b${i + 1}` && !(a.act === "delete" && blocks[i]!.type === "table" && !named)).map(untitle)));
    // A translation with holes is no translation: what the model skipped, or did not reach, is asked again, alone.
    const missing = chunk.filter((i) => !edits.get(i)?.length);
    if (translating || run.cut || missing.length === chunk.length) for (const i of missing) await one(i);
  }
  run.cut = lost;
  run.live.mark(step, "done");
  const notes = chunks.length > MAX_CHUNKS ? [SAY.leftOutEdit(run.locale, doc.title)] : [];
  const safe = compared(run, doc, blocks, [...edits.keys()].sort((a, b) => a - b).flatMap((i) => edits.get(i)!), material);
  propose(run, doc, safe.edits, [...safe.notes, ...notes]);
}

/** The second wait is about as long as the first, and never much longer. */
const AS_LONG = 1.25;
const LEAST_MS = 2000;

/**
 * The same letter came back. Its passages are asked for together, then the longest of those that stayed as they were,
 * one by one. When the time of the first answer has gone by once more, what is there is proposed.
 */
async function askAgain(run: Run, doc: CanvasDoc, blocks: Block[], targets: number[], material: Material, took: number): Promise<void> {
  const step = run.live.step("write", STEP.editing(doc.title));
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), Math.max(LEAST_MS, took * AS_LONG));
  const signal = AbortSignal.any([run.signal, late.signal]);
  const edits = new Map<number, Edit[]>();
  const keep = (i: number, found: Edit[]) => edits.set(i, ofItsOwn(blocks, blocks[i]!, found));
  // Whole, or up to where it was when its time was over.
  const write = async (format: "blocks" | "passage", given: string): Promise<{ text: string; whole: boolean }> => {
    const voice = voiceOf(run, format);
    let heard = "";
    try {
      const text = await generate(run, system(run, format, voice), [{ role: "user", content: orderIn(run, voice, [given]) }], { onDelta: (words) => void (heard += words), signal });
      return { text, whole: !run.cut };
    } catch (error) {
      check(run);
      if (!late.signal.aborted) throw error;
      return { text: heard, whole: false };
    }
  };
  try {
    // « Thank you. » has little to be warmer with.
    const worth = targets.filter((i) => saysSomething(blocks[i]!, 6));
    if (worth.length > 1) {
      const { text, whole } = await write("blocks", fence(doc.title, worth.slice(0, MAX_AGAIN).map((i) => label(blocks[i]!, i)).join("\n")));
      run.cut = !whole;
      const parser = new LineProtocol();
      const acts = wholeOnes(run, [...parser.push(text).acts, ...parser.end().acts]).filter(({ act }) => act !== "delete");
      for (const i of worth) keep(i, blockEdits(blocks, acts.filter((a) => "id" in a && a.id === `b${i + 1}`).map(untitle)));
    }
    const left = worth.filter((i) => !edits.get(i)?.length).sort((a, b) => blockText(blocks[b]!).length - blockText(blocks[a]!).length);
    for (const i of left) {
      if (late.signal.aborted) break;
      const { text, whole } = await write("passage", fence("passage", blockText(blocks[i]!)));
      if (whole) keep(i, rewritten(blocks[i]!, cleanPassage(text), undefined));
    }
  } finally {
    clearTimeout(timer);
  }
  run.cut = false;
  run.live.mark(step, "done");
  const safe = compared(run, doc, blocks, [...edits.keys()].sort((a, b) => a - b).flatMap((i) => edits.get(i)!), material);
  propose(run, doc, safe.edits, safe.notes);
}
/** As many passages as one request holds. */
const MAX_AGAIN = 24;

/** « (title) » is a hint for the model, sometimes copied back. */
const untitle = (act: Directive): Directive => ("text" in act ? { ...act, text: act.text.replace(/^\s*\((?:title|table|list)\)\s*/i, "") } : act);

const slideLine = (slide: Slide, i: number): string => `[s${i + 1}] ${deckLines(slide).join("\n")}`;

export async function editSlides(run: Run, doc: CanvasDoc): Promise<void> {
  if (doc.content.kind !== "slides") return;
  const { slides } = doc.content;
  const at = slides.findIndex((s) => s.id === run.input.selection?.slideId);
  const shape = editShape(run.input.text || run.request);
  if (shape === "delete" && at >= 0) return propose(run, doc, [{ op: { op: "delete_slide", slideId: slides[at]!.id } }]);
  const material = await gather(run, { figures: true });
  const voice = voiceOf(run, "slideEdits");
  const lines = slides.map(slideLine);
  const deck = slides.map((slide) => `SLIDE: ${deckLines(slide).join("\n")}`).join("\n");
  const words = [...saidByThem(run), deck, ...material.sources.flatMap((s) => s.passages.map((p) => p.text))].join("\n");
  const [given, dollars, before] = [numbersIn(words), dollarsIn(words), beforeOf(slides)];
  const without = wantsWithout(run.request);
  const suggest = (ops: DocOp[], notes: string[]): void => {
    const gone = without ? [] : drawingsGone(slides, ops);
    propose(run, doc, ops.map((op) => ({ op })), [...material.problems, ...notes, ...(gone.length ? [SAY.drawingsGone(run.locale, gone.join("; "))] : [])]);
  };
  const step = run.live.step("write", STEP.editing(doc.title));

  // « In English », « bring it down to five »: the whole deck is written again, and only what differs is proposed.
  const anew = system(run, "slides", voice);
  if (at < 0 && !someSlides(run.request) && (shape === "whole" || wholeDeck(run.request)) && tokens(deck) * 2 < roomFor(anew, run.request)) {
    const numbered = numberSources(material.sources, run.request, Math.floor(roomFor(anew, run.request, deck) * 0.6));
    const reader = new DeckReader(given, voice.locale, { cover: true, notes: asksNotes(run.request), dollars, before, free: true });
    const text = await generate(run, anew, [{ role: "user", content: orderIn(run, voice, [fence(doc.title, deck), numbered.prompt]) }], { making: "slides" });
    const written = [...reader.push(text.replace(/ ?\[\d{1,3}\]/g, "")), ...reader.end()];
    run.live.mark(step, "done");
    const stay = written.length > 0 && slides.some((s) => s.notes) ? [SAY.notesStay(run.locale)] : [];
    return suggest(written.length ? deckEdits(slides, written, without) : [], stay);
  }

  const systemText = system(run, "slideEdits", voice);
  const room = roomFor(systemText, run.request);
  const only = at >= 0 && shape !== "insert";
  const { keep, cut } = only ? { keep: [at], cut: false } : choose(lines, run.request, Math.floor(room * 0.6), new Set([0]));
  const numbered = numberSources(material.sources, run.request, Math.floor(room * 0.4));
  const full = await generate(run, systemText, [{ role: "user", content: orderIn(run, voice, [fence(doc.title, keep.map((i) => lines[i]).join("\n")), numbered.prompt]) }], { making: "slides" });
  run.live.mark(step, "done");
  const parser = new LineProtocol();
  let acts = wholeOnes(run, [...parser.push(full).acts, ...parser.end().acts]);
  // One slide was asked for and the model gave only its new line.
  if (only && !run.cut && !acts.some((a) => "id" in a)) acts = [{ act: "replace", id: `s${at + 1}`, text: acts[0]?.act === "slide" ? acts[0].text : cleanPassage(full) }];
  const ops: DocOp[] = [];
  const tails = new Map<string | null, string | null>();
  const lastOf = (added: DocOp[]): string | undefined => added.flatMap((op) => (op.op === "insert_slide" ? [op.slide.id] : [])).at(-1);
  let last: string | null = (at >= 0 ? slides[at] : slides.at(-1))?.id ?? null;
  for (const act of acts) {
    if (act.act === "slide") {
      const added = slideEdits(act.text, given, voice.locale, { dollars, before, after: last });
      ops.push(...added);
      last = lastOf(added) ?? last;
      continue;
    }
    if (act.act !== "replace" && act.act !== "insert" && act.act !== "delete") continue;
    const index = act.id === "end" || act.id === "fin" ? slides.length - 1 : act.id === "start" ? 0 : Number(act.id.slice(1)) - 1;
    const old = act.id.startsWith("b") ? undefined : slides[index];
    if (act.act !== "insert" && (!old || !keep.includes(index))) continue;
    if (act.act === "delete") ops.push({ op: "delete_slide", slideId: old!.id });
    else if (act.act === "replace") ops.push(...slideEdits(act.text, given, voice.locale, { dollars, before, without, old: old! }));
    else {
      // Two slides put after the same one stand in the order they were written in.
      const place = act.before ? (slides[index - 1]?.id ?? null) : (old?.id ?? last);
      const added = slideEdits(act.text, given, voice.locale, { dollars, before, after: tails.get(place) ?? place });
      ops.push(...added);
      tails.set(place, lastOf(added) ?? tails.get(place) ?? place);
    }
  }
  suggest(ops, cut ? [SAY.leftOut(run.locale, doc.title)] : []);
}
