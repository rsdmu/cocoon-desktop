import type { Outcome } from "@cocoon/harness";
import { parseA1, toA1, type Slide, type Block, type EmailContent } from "@cocoon/shared";
import { CitationFilter, fence, numberSources, type Passage, type Source } from "./context.js";
import { dropMarks, Draft, isPreamble, slideOf, slidesFromMarkdown, textOf } from "./draft.js";
import { piecesToBlocks, sayDoubts, viaHarness } from "./harness.js";
import { fold } from "./language.js";
import { MarkdownReader, blocksOf, stripMarks } from "./markdown.js";
import { addressesIn, gather, senderOf, type Material } from "./material.js";
import { userPrompt, type Format } from "./prompt.js";
import { LineProtocol } from "./protocol.js";
import { cite, generate, history, roomFor, sayNothing, system, wholeOnes, type Run } from "./run.js";
import { dollarsIn, numbersIn, sheetText } from "./sheets.js";
import { sheetFromTable, type MadeSheet } from "./sheetTable.js";
import { sheetActs } from "./sheetActs.js";
import { SheetWork } from "./sheetWork.js";
import { SAY, STEP, UNTITLED } from "./words.js";

const ABOUT_OPEN = /\b(?:this|it|that|these|open|current|above|ce|cet|cette|ces|ouvert|ouverte|ci-dessus|ceci|cela)\b/;

/** The open document is material only when the request points at it, or when it is a PDF. */
const aboutDoc = (run: Run): boolean => Boolean(run.doc && (run.doc.content.kind === "source" || run.input.selection || ABOUT_OPEN.test(fold(run.request))));

/** Nothing could be read of what was attached: the work would be invented, so it is not made. */
function unreadable(run: Run, material: Material): boolean {
  if (!material.problems.length || material.sources.length) return false;
  run.live.note(material.problems.join(" "));
  return true;
}

function prepare(run: Run, format: Format, sources: Source[], extra: string[] = []): { system: string; messages: Array<{ role: "user" | "assistant"; content: string }>; passages: Passage[]; cut: string[] } {
  const systemText = system(run, format);
  const past = history(run);
  const room = roomFor(systemText, run.request, ...extra, ...past.map((t) => t.content));
  const numbered = numberSources(sources, run.request, room);
  return {
    system: systemText,
    messages: [...past, { role: "user", content: userPrompt(run.locale, run.request, [numbered.prompt, ...extra]) }],
    passages: numbered.passages,
    cut: numbered.cut,
  };
}

function closing(run: Run, material: Material, cut: string[]): void {
  for (const sentence of material.problems) run.live.note(sentence);
  if (cut.length) run.live.note(SAY.leftOut(run.locale, cut.join(", ")));
}

function signatureBlocks(run: Run, written: string): Block[] {
  const signature = run.cut ? "" : run.settings.letterhead.signature.trim();
  const opening = fold(signature.split("\n")[0]!.trim());
  if (!signature || fold(written.slice(-400)).includes(opening)) return [];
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
  const outcome = await viaHarness(run, { sources: material.sources, hint: isLetter ? "letter" : /\b(?:summar\w*|resum\w*)\b/.test(fold(run.request)) ? "summary" : "report" });
  if (outcome) return writeOutcome(run, material, outcome, isLetter);
  const prompt = prepare(run, "write", material.sources);
  const step = run.live.step("write", STEP.writing);
  const draft = new Draft(run, undefined, (part) => ({ kind: "text", blocks: "block" in part ? [part.block] : [] }));
  const filter = new CitationFilter(prompt.passages);
  const stream = new BlockStream(filter, (block) => draft.add({ block }));
  try {
    await generate(run, prompt.system, prompt.messages, (d) => stream.push(d));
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

const HEADER = /^\W*(subject(?: line)?|objet|sujet|to|from|cc|à|de)\W*?\s*:\W*\s*(.*)$/i;

export async function writeEmail(run: Run): Promise<void> {
  const { doc } = run;
  const answered = doc?.content.kind === "email" ? doc.content.email : null;
  const material = await gather(run, { doc: Boolean(answered) || aboutDoc(run) });
  if (unreadable(run, material)) return;
  const prompt = prepare(run, "email", material.sources);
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
      if (/^(?:subject|objet|sujet)/i.test(header[1]!) && !email.subject) email.subject = stripMarks(header[2]!).replace(/\*+$/, "").trim().slice(0, 200);
      return;
    }
    body = true;
    draft.add({ block });
  });
  try {
    await generate(run, prompt.system, prompt.messages, (d) => stream.push(d));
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

export async function writeSlides(run: Run): Promise<void> {
  const material = await gather(run, { doc: aboutDoc(run) });
  if (unreadable(run, material)) return;
  const prompt = prepare(run, "slides", material.sources);
  const step = run.live.step("write", STEP.writing);
  let title = "";
  const draft = new Draft(run, undefined, (part) => ({ kind: "slides", slides: "slide" in part ? [part.slide] : [] }));
  const filter = new CitationFilter(prompt.passages);
  // A title page waits for a slide that says something: a deck of titles is not a deck.
  let cover: Slide | null = null;
  const add = (line: string) => {
    const slide = slideOf(line.replace(/ ?\[\d{1,3}\]/g, ""), draft.count === 0 && !cover);
    if (!slide || draft.count >= 20) return;
    if (!slide.bullets.length) {
      if (!draft.count) cover ??= slide;
      return;
    }
    if (cover) draft.add({ slide: cover });
    title ||= cover?.title ?? slide.title;
    cover = null;
    draft.add({ slide });
  };
  const lines = new LineProtocol();
  const take = (parsed: ReturnType<LineProtocol["push"]>) => {
    for (const act of parsed.acts) if (act.act === "slide") add(act.text);
  };
  const full = await generate(run, prompt.system, prompt.messages, (d) => take(lines.push(filter.push(d))));
  take(lines.push(filter.end()));
  take(lines.end());
  if (!draft.doc) for (const line of slidesFromMarkdown(full)) add(line);
  if (!draft.doc) {
    cover = null;
    const outcome = await viaHarness(run, { sources: material.sources, hint: "slides" });
    if (outcome) run.cut = false;
    if (outcome?.kind === "slides") for (const s of outcome.slides) add([s.title, ...s.bullets].map((part) => part.replace(/\|/g, "/")).join(" | "));
  }
  run.live.mark(step, "done");
  if (!draft.doc) return sayNothing(run);
  cite(run, filter.used);
  run.live.note(SAY.wroteSlides(run.locale, String(draft.count), title));
  closing(run, material, prompt.cut);
}

export async function writeSheet(run: Run): Promise<void> {
  const material = await gather(run, { doc: aboutDoc(run) });
  if (unreadable(run, material)) return;
  const prompt = prepare(run, "table", material.sources);
  const step = run.live.step("write", STEP.writing);
  const full = wholeOnes(run, (await generate(run, prompt.system, prompt.messages)).split("\n")).join("\n");
  run.live.mark(step, "done");
  const checking = run.live.step("tool", STEP.calculating);
  const words = [run.request, ...prompt.passages.map((p) => p.text)].join("\n");
  const given = numbersIn(words);
  const heading = /^#{1,3}\s+(.+)$/m.exec(full)?.[1];
  const title = heading ? stripMarks(heading).slice(0, 80) : UNTITLED.sheet[run.locale];
  let made = sheetFromTable(full.replace(/ ?\[\d{1,3}\](?=\s*(?:\||$))/gm, ""), title.replace(/[\\/?*[\]:]/g, " ").slice(0, 31).trim(), given, run.locale, dollarsIn(words));
  if (made && (made.empty.length || made.wrong.length)) made = await repaired(run, made, given, prompt.messages);
  run.live.mark(checking, made ? "done" : "failed");
  // No table came: what was written instead is still an answer.
  if (!made) return run.cut || !full.trim() ? sayNothing(run) : run.live.note(full.trim());
  const content = { kind: "sheet" as const, sheets: new SheetWork([made.sheet], made.sheet, given, run.locale).result() };
  new Draft(run, title, () => content).open(content, title);
  run.live.note(SAY.wroteSheet(run.locale, title));
  if (made.empty.length) run.live.note(SAY.leftEmpty(run.locale, String(made.empty.length)));
  if (made.wrong.length) run.live.note(SAY.badFormula(run.locale, String(made.wrong.length)));
  if (made.said.length) run.live.note(made.said.map((line) => `- ${line}`).join("\n"));
  closing(run, material, prompt.cut);
}

/** The cells left out are asked for once more, alone, with the sheet in view: 19 becomes =23-4, or stays empty. */
async function repaired(run: Run, made: MadeSheet, given: Set<number>, asked: Array<{ role: "user" | "assistant"; content: string }>): Promise<MadeSheet> {
  const systemText = system(run, "cells");
  const lines = [...made.empty.map((w) => `${w.ref}: ${w.formula}`), ...made.wrong.map((w) => `${w.ref}: ${w.formula} → ${w.error}`)].slice(0, 20);
  const view = sheetText(made.sheet, run.request, Math.floor(roomFor(systemText, ...asked.map((m) => m.content)) / 2));
  const full = await generate(run, systemText, [{ role: "user", content: `${asked.at(-1)!.content}\n\n${fence(made.sheet.name, view.text)}\n\n${SAY.missingCells(run.locale, lines.join("\n"))}` }]);
  const work = new SheetWork([made.sheet], made.sheet, given, run.locale);
  const open = new Set([...made.empty, ...made.wrong].map((w) => w.ref));
  work.run(sheetActs(full).filter((act) => act.act === "cell" && open.has(toA1(act.at.startRow, act.at.startCol))));
  work.settle();
  const [sheet] = work.result();
  const still = ({ ref }: { ref: string }): boolean => {
    const at = parseA1(ref)!;
    const cell = sheet!.rows[at.startRow]?.[at.startCol];
    return !cell || (cell.value === null && !cell.formula);
  };
  return { ...made, sheet: sheet!, empty: made.empty.filter(still), wrong: made.wrong.filter(still) };
}
