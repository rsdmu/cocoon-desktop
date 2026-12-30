import type { Outcome } from "@cocoon/harness";
import { isSigned, parseA1, recalculate, toA1, type Block, type CanvasDoc, type Cell, type EmailContent, type Slide } from "@cocoon/shared";
import { CitationFilter } from "./citing.js";
import { fence, numberSources, type Passage, type Source } from "./context.js";
import { DeckReader, asksChart, asksNotes } from "./deck.js";
import { countAsked, countWanted, rejoined, saysOver, slideCount, towards } from "./deckCount.js";
import { dropMarks, Draft, isPreamble, slideOf, slidesFromMarkdown, textOf } from "./draft.js";
import { piecesToBlocks, sayDoubts, viaHarness } from "./harness.js";
import { besideOpen } from "./intent.js";
import { fold, keywords } from "./language.js";
import { MarkdownReader, blocksOf, stripMarks } from "./markdown.js";
import { addressesIn } from "./addresses.js";
import { docSource, gather, senderOf, type Material } from "./material.js";
import { SPEAK, type Format } from "./prompt.js";
import { cite, generate, history, roomFor, saidByThem, sayNothing, system, wholeOnes, type Run } from "./run.js";
import { sheetActs } from "./sheetActs.js";
import { sharesOff, unwaited, waitingFor } from "./sheetMends.js";
import { apartFromWhole } from "./sheetWholes.js";
import { sheetFromTable, type MadeSheet } from "./sheetTable.js";
import { SheetWork } from "./sheetWork.js";
import { dollarsIn, isEmpty, numbersIn, sheetText } from "./sheets.js";
import { orderIn, voiceOf, type Voice } from "./voice.js";
import { SAY, STEP, UNTITLED } from "./words.js";

const ABOUT_OPEN = /\b(?:this|it|that|these|open|current|above|ce|cet|cette|ces|ouvert|ouverte|ci-dessus|ceci|cela)\b/;

/** « Make a poster for the bake sale », beside a letter on the bake sale: the day and the place are in it. */
function saidInOpen(run: Run, doc: CanvasDoc): boolean {
  const beside = doc.content.kind === "text" || doc.content.kind === "email" ? besideOpen(run.request) : null;
  if (!beside) return false;
  const known = new Set(keywords(docSource(doc, run.locale).passages.map(({ text }) => text).join("\n")));
  const asking = new Set(keywords(beside.asked));
  return keywords(run.request).some((word) => known.has(word) && !asking.has(word));
}

/** The open document is material only when the request points at it, or when it is a PDF. */
const aboutDoc = (run: Run): boolean => Boolean(run.doc && (run.doc.content.kind === "source" || run.input.selection || ABOUT_OPEN.test(fold(run.request)) || saidInOpen(run, run.doc)));

/** Nothing could be read of what was attached: the work would be invented, so it is not made. */
function unreadable(run: Run, material: Material): boolean {
  if (!material.problems.length || material.sources.length) return false;
  run.live.note(material.problems.join(" "));
  return true;
}

function prepare(run: Run, format: Format, voice: Voice, sources: Source[], extra: string[] = []): { system: string; messages: Array<{ role: "user" | "assistant"; content: string }>; passages: Passage[]; cut: string[] } {
  const systemText = system(run, format, voice);
  const past = history(run);
  const room = roomFor(systemText, run.request, ...extra, ...past.map((t) => t.content));
  const numbered = numberSources(sources, run.request, room);
  return {
    system: systemText,
    messages: [...past, { role: "user", content: orderIn(run, voice, [numbered.prompt, ...extra]) }],
    passages: numbered.passages,
    cut: numbered.cut,
  };
}

function closing(run: Run, material: Material, cut: string[]): void {
  for (const sentence of material.problems) run.live.note(sentence);
  if (cut.length) run.live.note(SAY.leftOut(run.locale, cut.join(", ")));
}

/** The first letter or email: the window asks which name signs, while it is written. */
function askName(run: Run): void {
  const { letterhead, nameAsked } = run.settings;
  if (nameAsked || letterhead.signature.trim() || (run.device.kind !== "desktop" && run.device.kind !== "browser")) return;
  run.live.message.asksName = true;
  run.live.save();
}

/** The signature as it is now: it may have been given while the text was written. */
function signatureBlocks(run: Run, written: string): Block[] {
  const signature = run.cut ? "" : run.deps.settings.get().letterhead.signature.trim();
  if (!signature || isSigned(written, signature.split("\n")[0]!)) return [];
  return blocksOf(signature.split("\n").join("\n\n"));
}

/** Streams Markdown into blocks, without the fence, the preamble and the marks of sources. */
class BlockStream {
  text = "";
  private readonly reader = new MarkdownReader("cocoon");
  private started = false;

  constructor(
    private readonly filter: CitationFilter,
    private readonly give: (block: Block) => void,
  ) {}

  push(delta: string): void {
    this.take(this.reader.push(this.filter.push(delta)));
  }

  end(): void {
    this.take([...this.reader.push(this.filter.end()), ...this.reader.end()]);
  }

  private take(blocks: Block[]): void {
    for (const raw of blocks) {
      const block = dropMarks(raw);
      if (!this.started && isPreamble(textOf(block))) continue;
      this.started = true;
      this.text += `${textOf(block)}\n`;
      this.give(block);
    }
  }
}

export async function writeText(run: Run): Promise<void> {
  const material = await gather(run, { doc: aboutDoc(run) });
  if (unreadable(run, material)) return;
  const isLetter = /\b(?:letter|lettre)\b/.test(fold(run.request));
  if (isLetter) askName(run);
  const outcome = await viaHarness(run, { sources: material.sources, hint: isLetter ? "letter" : /\b(?:summar\w*|resum\w*)\b/.test(fold(run.request)) ? "summary" : "report" });
  if (outcome) return writeOutcome(run, material, outcome, isLetter);
  const prompt = prepare(run, "write", voiceOf(run, "write", material.sources), material.sources);
  const step = run.live.step("write", STEP.writing);
  const draft = new Draft(run, undefined, (part) => ({ kind: "text", blocks: "block" in part ? [part.block] : [] }));
  const filter = new CitationFilter(prompt.passages);
  const stream = new BlockStream(filter, (block) => draft.add({ block }));
  try {
    await generate(run, prompt.system, prompt.messages, { onDelta: (d) => stream.push(d) });
  } finally {
    stream.end();
  }
  if (isLetter && draft.doc) for (const block of signatureBlocks(run, stream.text)) draft.add({ block });
  run.live.mark(step, "done");
  if (!draft.doc) return sayNothing(run);
  cite(run, filter.used);
  run.live.note(SAY.wrote(run.locale, titleOf(run, draft.doc.id)));
  closing(run, material, prompt.cut);
}

/** The checked work of the harness, put on the left in one go. */
function writeOutcome(run: Run, material: Material, outcome: Outcome, isLetter: boolean): void {
  const blocks = outcome.kind === "answer" ? blocksOf(outcome.text.replace(/ ?\[\d{1,3}\]/g, "")) : piecesToBlocks(outcome);
  const draft = new Draft(run, outcome.kind === "document" && outcome.title ? outcome.title : undefined, (part) => ({ kind: "text", blocks: "block" in part ? [part.block] : [] }));
  for (const block of blocks) draft.add({ block });
  if (isLetter && draft.doc) for (const block of signatureBlocks(run, blocks.map(textOf).join("\n"))) draft.add({ block });
  if (!draft.doc) return sayNothing(run);
  run.live.note(SAY.wrote(run.locale, titleOf(run, draft.doc.id)));
  sayDoubts(run, outcome);
  closing(run, material, []);
}

function titleOf(run: Run, id: string): string {
  try {
    return run.deps.docs.get(id).title;
  } catch {
    return UNTITLED.document[run.locale];
  }
}

const HEADER = /^\W*(subject(?: line)?|objet|sujet|asunto|assunto|oggetto|betreff|onderwerp|to|from|cc|à|de)\W*?\s*:\W*\s*(.*)$/i;

export async function writeEmail(run: Run): Promise<void> {
  const { doc } = run;
  const answered = doc?.content.kind === "email" ? doc.content.email : null;
  const material = await gather(run, { doc: Boolean(answered) || aboutDoc(run) });
  if (unreadable(run, material)) return;
  askName(run);
  const prompt = prepare(run, "email", voiceOf(run, "email", material.sources), material.sources);
  const reply = /\b(?:reply|respond|answer|repond\w*|reponse)\b/.test(fold(run.request));
  const original = answered?.replyTo ?? (reply && answered ? { from: "", subject: answered.subject, date: "", text: answered.blocks.map(textOf).join("\n") } : undefined);
  // Addresses come from the person or from the head of the message, never from the model.
  const asked = addressesIn(run.input.text);
  const sender = reply ? (addressesIn(original?.from ?? "")[0] ?? senderOf(run, material.sources)) : null;
  const email: EmailContent = { to: asked.length ? asked : sender ? [sender] : [], cc: [], subject: "", blocks: [], ...(original ? { replyTo: original } : {}) };
  if (reply && original?.subject) email.subject = /^re\s*:/i.test(original.subject) ? original.subject : `Re: ${original.subject}`;

  const step = run.live.step("write", STEP.writing);
  const draft = new Draft(run, undefined, (part) => {
    email.subject ||= UNTITLED.email[run.locale];
    return { kind: "email", email: { ...email, blocks: "block" in part ? [part.block] : [] } };
  });
  const outcome = await viaHarness(run, { sources: material.sources, hint: reply ? "reply" : "email" });
  if (outcome) {
    if (outcome.kind === "email" && !email.subject) email.subject = stripMarks(outcome.subject).trim().slice(0, 200);
    const blocks = piecesToBlocks(outcome);
    for (const block of blocks) draft.add({ block });
    if (draft.doc) for (const block of signatureBlocks(run, blocks.map(textOf).join("\n"))) draft.add({ block });
    run.live.mark(step, "done");
    if (!draft.doc) return sayNothing(run);
    run.live.note(SAY.wroteEmail(run.locale, email.subject));
    sayDoubts(run, outcome);
    return closing(run, material, []);
  }
  const filter = new CitationFilter(prompt.passages);
  let body = false;
  const stream = new BlockStream(filter, (block) => {
    const header = body ? null : HEADER.exec(textOf(block));
    if (header) {
      if (/^(?:subject|objet|sujet|asunto|assunto|oggetto|betreff|onderwerp)/i.test(header[1]!) && !email.subject) email.subject = stripMarks(header[2]!).replace(/\*+$/, "").trim().slice(0, 200);
      return;
    }
    body = true;
    // The model is told that it is Cocoon, and signs. The person is the one who writes.
    if (/^\W*cocoon\W*$/i.test(textOf(block)) && !/\bcocoon\b/i.test(run.request)) return;
    draft.add({ block });
  });
  try {
    await generate(run, prompt.system, prompt.messages, { onDelta: (d) => stream.push(d) });
  } finally {
    stream.end();
  }
  if (draft.doc) for (const block of signatureBlocks(run, stream.text)) draft.add({ block });
  run.live.mark(step, "done");
  if (!draft.doc) return sayNothing(run);
  cite(run, filter.used);
  run.live.note(SAY.wroteEmail(run.locale, email.subject));
  closing(run, material, prompt.cut);
}

const MAX_SLIDES = 20;

export async function writeSlides(run: Run): Promise<void> {
  const material = await gather(run, { doc: aboutDoc(run), figures: true });
  if (unreadable(run, material)) return;
  const spoken = asksNotes(run.request);
  const voice = voiceOf(run, "slides", material.sources);
  const prompt = prepare(run, "slides", voice, material.sources, [...slideCount(run.request, voice.locale), ...(spoken ? [SPEAK[voice.locale]] : [])]);
  const step = run.live.step("write", STEP.writing);
  let title = "";
  const draft = new Draft(run, undefined, (part) => ({ kind: "slides", slides: "slide" in part ? [part.slide] : [] }));
  const filter = new CitationFilter(prompt.passages);
  // A title page waits for a slide that says something: a deck of titles is not a deck.
  let cover: Slide | null = null;
  const beyond: Slide[] = [];
  const add = (slide: Slide | null) => {
    if (!slide) return;
    if (!slide.bullets.length && !slide.table && !slide.chart) {
      if (!draft.count) cover ??= slide;
      return;
    }
    if (draft.count >= MAX_SLIDES) return void beyond.push(slide);
    if (cover) draft.add({ slide: cover });
    title ||= cover?.title ?? slide.title;
    cover = null;
    draft.add({ slide });
  };
  const words = [...saidByThem(run), ...prompt.passages.map((p) => p.text)].join("\n");
  const given = numbersIn(words);
  const deck = new DeckReader(given, voice.locale, { cover: true, notes: spoken, chart: asksChart(run.request), dollars: dollarsIn(words), words, split: !countAsked(run.request) });
  const full = await generate(run, prompt.system, prompt.messages, { making: "slides", onDelta: (d) => deck.push(filter.push(d)).forEach(add) });
  [...deck.push(filter.end()), ...deck.end()].forEach(add);
  const fromLines = (lines: string[]) => lines.forEach((line) => add(slideOf(line, draft.count === 0 && !cover)));
  if (!draft.doc) fromLines(slidesFromMarkdown(full));
  if (!draft.doc) {
    cover = null;
    const outcome = await viaHarness(run, { sources: material.sources, hint: "slides" });
    if (outcome) run.cut = false;
    if (outcome?.kind === "slides") fromLines(outcome.slides.map((s) => [s.title, ...s.bullets].map((part) => part.replace(/\|/g, "/")).join(" | ")));
  }
  const wanted = countWanted(run.request);
  if (spoken) draft.rework((slides) => deck.spoken(slides));
  if (wanted) draft.rework((slides) => towards(slides, wanted, deck.over));
  draft.rework((slides) => rejoined(slides, deck.over));
  run.live.mark(step, "done");
  if (!draft.doc) return sayNothing(run);
  cite(run, filter.used);
  run.live.note(SAY.wroteSlides(run.locale, String(draft.count), title));
  if (deck.over.length) run.live.note(SAY.noRoom(run.locale, saysOver(deck.over.map((one) => one.slide), run.locale)));
  if (beyond.length) run.live.note(SAY.noMore(run.locale, String(MAX_SLIDES), saysOver(beyond, run.locale, draft.doc.content.kind === "slides" ? draft.doc.content.slides : [])));
  const partial = deck.leftOut();
  if (partial.length) run.live.note(SAY.chartPart(run.locale, partial.join("; ")));
  if (deck.unread.length) run.live.note(SAY.notOnChart(run.locale, deck.unread.slice(0, 6).join("; ") + (deck.unread.length > 6 ? "…" : "")));
  if (deck.unsure.length) run.live.note(SAY.unsureChart(run.locale, deck.unsure.slice(0, 6).join("; ")));
  closing(run, material, prompt.cut);
}

/** « Chairs, Price »: how a person finds a cell again. */
function placeName(rows: Cell[][], ref: string): string {
  const { startRow, startCol } = parseA1(ref)!;
  const names = [rows[startRow]?.[0], rows[0]?.[startCol]].map((cell) => String(cell?.value ?? "").trim());
  return names.every(Boolean) ? `${names[0]} (${names[1]})` : ref;
}

export async function writeSheet(run: Run): Promise<void> {
  const material = await gather(run, { doc: aboutDoc(run) });
  if (unreadable(run, material)) return;
  const voice = voiceOf(run, "table", material.sources);
  const prompt = prepare(run, "table", voice, material.sources);
  const step = run.live.step("write", STEP.writing);
  const full = wholeOnes(run, (await generate(run, prompt.system, prompt.messages, { making: "sheet" })).split("\n")).join("\n");
  run.live.mark(step, "done");
  const checking = run.live.step("tool", STEP.calculating);
  const words = [run.request, ...prompt.passages.map((p) => p.text)].join("\n");
  const given = numbersIn(words);
  const heading = /^#{1,3}\s+(.+)$/m.exec(full)?.[1];
  const title = heading ? stripMarks(heading).slice(0, 80) : UNTITLED.sheet[voice.locale];
  let made = sheetFromTable(full.replace(/ ?\[\d{1,3}\](?=\s*(?:\||$))/gm, ""), title.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim(), given, voice.locale, dollarsIn(words), words);
  const { cut } = run;
  // A cell that the model left without anything is told, and not asked for: that step is as it was measured.
  if (made && (made.empty.some(({ formula }) => formula) || made.wrong.length)) made = await filledIn(run, voice, made, given, prompt.messages, words);
  run.cut = cut;
  run.live.mark(checking, made ? "done" : "failed");
  // No table came: what was written instead is still an answer.
  if (!made) return run.cut || !full.trim() ? sayNothing(run) : run.live.note(full.trim());
  const content = { kind: "sheet" as const, sheets: new SheetWork([made.sheet], made.sheet, given, voice.locale).result() };
  new Draft(run, title, () => content).open(content, title);
  const works = made.sheet.rows.some((row) => row.some((cell) => cell.formula));
  run.live.note([SAY.wroteSheet(run.locale, title), ...(works ? [SAY.totalsAreFormulas(run.locale)] : [])].join(" "));
  // Cells that the model forgot, though their figures were given: it is not true that nobody gave them.
  const [nobodyGave, forgotten] = [made.empty.filter(({ formula }) => formula), made.empty.filter(({ formula }) => !formula)];
  if (nobodyGave.length) run.live.note(SAY.leftEmpty(run.locale, String(nobodyGave.length)));
  if (forgotten.length) run.live.note(SAY.notFound(run.locale, forgotten.slice(0, 8).map(({ ref }) => placeName(made.sheet.rows, ref)).join(", ") + (forgotten.length > 8 ? "…" : "")));
  if (made.wrong.length + made.drafts) run.live.note(SAY.badFormula(run.locale, String(made.wrong.length + made.drafts)));
  if (made.said.length) run.live.note(made.said.map((line) => `- ${line}`).join("\n"));
  closing(run, material, prompt.cut);
}

/** The cells left out are asked for once more, alone, with the sheet in view: 19 becomes =23-4, or stays empty. */
async function filledIn(run: Run, voice: Voice, made: MadeSheet, given: Set<number>, asked: Array<{ role: "user" | "assistant"; content: string }>, words: string): Promise<MadeSheet> {
  const systemText = system(run, "cells", voice);
  const lines = [...made.empty.filter(({ formula }) => formula).map((w) => `${w.ref}: ${w.formula}`), ...made.wrong.map((w) => `${w.ref}: ${w.formula} → ${w.error}`)].slice(0, 20);
  const [plain] = recalculate([{ ...made.sheet, rows: unwaited(made.sheet.rows) }]);
  const view = sheetText(plain!, run.request, Math.floor(roomFor(systemText, ...asked.map((m) => m.content)) / 2));
  const full = await generate(run, systemText, [{ role: "user", content: `${asked.at(-1)!.content}\n\n${fence(made.sheet.name, view.text)}\n\n${SAY.missingCells(voice.locale, lines.join("\n"))}` }], { making: "sheet" });
  const work = new SheetWork([plain!], plain!, given, voice.locale);
  const open = new Set([...made.empty, ...made.wrong].map((w) => w.ref));
  work.run(sheetActs(full).filter((act) => act.act === "cell" && open.has(toA1(act.at.startRow, act.at.startCol))));
  work.settle();
  const [filled] = work.result();
  // Parts that still do not add up to what is shared stay empty.
  const off = new Set(sharesOff(filled!.rows, words).map(({ ref }) => ref));
  const rows = filled!.rows.map((row, r) => row.map((cell, c): Cell => (off.has(toA1(r, c)) ? { value: null, author: "cocoon" } : cell)));
  apartFromWhole(rows);
  waitingFor(rows, [...open], words);
  const [sheet] = recalculate([{ ...filled!, rows }]);
  const still = ({ ref }: { ref: string }): boolean => {
    const at = parseA1(ref)!;
    const cell = sheet!.rows[at.startRow]?.[at.startCol];
    return !cell || (cell.value === null && !cell.formula);
  };
  return { ...made, sheet: sheet!, empty: made.empty.filter(still), wrong: made.wrong.filter(still) };
}

