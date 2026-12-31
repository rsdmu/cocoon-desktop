import type { LocalModel, Outcome, Passage as Read, Task, TaskInput, TaskKind } from "@cocoon/harness";
import { createChecks, createEvidence, createHarness, OPEN_TEXT, otherLanguage, recipes } from "@cocoon/harness";
import { newId, runsOf, type Bilingual, type Block, type RunStep } from "@cocoon/shared";
import { foundNothing } from "./asides.js";
import { notSaidAgain } from "./saidAgain.js";
import { CitationFilter } from "./citing.js";
import type { Passage, Source } from "./context.js";
import { cite, check, history, orStop, type Run } from "./run.js";

const evidence = createEvidence();
const checks = createChecks(evidence);

/** The task of the last answer of a conversation: « shorter » continues it. Never on the disk. */
const last = new Map<string, { task: Task; sources: Source[] }>();
const KEPT = 50;

const id = (n: number): string => `d${n + 1}`;

/**
 * Written the simple way for now: made part by part, a letter took over three minutes on a busy
 * computer (24 December 2026) and showed nothing before its end. Take a kind out once it is measured.
 */
const NOT_YET: ReadonlySet<TaskKind> = new Set<TaskKind>(["letter", "report"]);

/**
 * Cocoon Wing works the simple way: so it was measured (27 December 2026), and so its predecessor was, no better with
 * the harness. Take it out of here only after a measure on cases nobody has seen.
 */
const SIMPLE_WAY: ReadonlySet<string> = new Set(["glimmer"]);

/** Whether there is a word in it: an empty result is no result. */
function holdsWords(outcome: Outcome): boolean {
  if (outcome.kind === "answer") return outcome.text.trim() !== "";
  if (outcome.kind === "cells") return outcome.cells.length > 0;
  return outcome.kind === "slides" ? outcome.slides.length > 0 : outcome.pieces.some((piece) => piece.text.trim() !== "");
}

/** The model with all its means (grammars, probabilities); null when it only takes words. */
async function modelOf(run: Run): Promise<LocalModel | null> {
  return (await run.deps.model.local?.(run.signal)) ?? null;
}

/** Cocoon Silk or Cocoon Wing, by the family of its model. Null when it only takes words. */
export async function familyOf(run: Run): Promise<string | null> {
  return (await orStop(run.signal, modelOf(run)))?.profile.family ?? null;
}

/**
 * Whether this model writes a whole short letter again without losing a word of it. Max does. Cocoon does too, in
 * more time: a line that is only added is asked for alone.
 */
export const writesAgain = (family: string | null, adds: boolean): boolean => family === "glimmer" || (family === "inkling" && !adds);

/** The language of the work, when it is one that this model writes poorly. Max writes the common ones as well as English. */
export async function weakLanguage(run: Run): Promise<Bilingual | undefined> {
  const abroad = otherLanguage(run.request);
  const model = abroad && (await orStop(run.signal, modelOf(run)));
  return model && (abroad.rare || !SIMPLE_WAY.has(model.profile.family)) ? abroad : undefined;
}

function guidance(run: Run): string[] {
  try {
    return run.deps.plugins.guidance(run.locale);
  } catch {
    return [];
  }
}

/** What went wrong, without its message: that could hold the person's words. */
export function traceOf(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const frame = /^ {4}at .*?([^\\/\s()]+:\d+:\d+)\)?$/m.exec(error.stack ?? "")?.[1];
  return [error.name, "status" in error ? error.status : undefined, frame].filter(Boolean).join(" ");
}

export interface Work {
  sources: Source[];
  hint?: TaskKind;
  target?: TaskInput["target"];
  /** The request has nothing to do with the last one: that task is not continued. */
  apart?: boolean;
  /** The open text is left aside: a task that was done on files is not continued either. */
  noFile?: boolean;
  /** When the files say nothing of it, it is asked again without them. */
  orWithout?: boolean;
}

/**
 * The harness does the work and what it returns was checked. Null: this model can only take
 * words, it is left to the simple way, the work is wanted in a language the harness does not know,
 * or it came to no result. The caller then does the work.
 */
export async function viaHarness(run: Run, work: Work): Promise<Outcome | null> {
  if (work.hint && NOT_YET.has(work.hint)) return null;
  const model = await orStop(run.signal, modelOf(run));
  if (!model || SIMPLE_WAY.has(model.profile.family)) return null;
  const { settings, live, session } = run;
  // The harness writes English and French. What it did before is no longer the last thing done.
  if (otherLanguage(run.request)) {
    last.delete(session.id);
    return null;
  }
  const steps = new Map<string, RunStep>();
  const before = work.apart ? undefined : last.get(session.id);
  const previous = work.noFile && before?.sources.length ? undefined : before;
  const input: TaskInput = {
    request: run.request,
    ui: run.locale,
    sources: work.sources.map((s, i) => ({ id: id(i), name: s.name, kind: "text", paragraphs: s.passages.map((p) => p.text) })),
    ...(work.target ? { target: work.target } : {}),
    ...(work.hint ? { hint: work.hint } : {}),
    tone: settings.tone,
    terms: settings.terminology.filter((t) => t.use),
    guidance: guidance(run),
    ...(run.told?.length ? { told: run.told } : {}),
    ...(previous ? { previous: previous.task } : {}),
    today: new Date().toLocaleDateString("en-CA"),
  };
  if (run.told?.length) run.gaveTold = true;
  const harness = createHarness({ model, evidence, checks, recipes });
  const result = await orStop(
    run.signal,
    harness.run(input, {
      signal: run.signal,
      // Words are shown once they were checked, so nothing on the screen is taken back.
      emit(event) {
        if (event.type !== "step") return;
        const step = steps.get(event.id);
        if (step) live.mark(step, event.state);
        else steps.set(event.id, live.step("write", event.say));
        if (!step && event.state !== "running") live.mark(steps.get(event.id)!, event.state);
      },
    }).catch((error: unknown) => {
      if (!run.signal.aborted) console.error(`[gateway] the harness gave up, the simple way is used: ${traceOf(error)}`);
      return null;
    }),
  );
  check(run);
  if (!result || !holdsWords(result.outcome)) return null;
  const { task, outcome } = result;
  // Only an answer drawn from the text says that the text is silent: « your letter did not mention the fee » may open a letter.
  if (work.orWithout && task.kind === "docqa" && outcome.kind === "answer" && foundNothing(outcome.text)) return viaHarness(run, { ...work, sources: [], noFile: true, orWithout: false });
  if (task.kind === "docqa" && outcome.kind === "answer") outcome.text = notSaidAgain(outcome.text, history(run).findLast(({ role }) => role === "assistant")?.content ?? "", run.request);
  // « Shorter », after an answer written the simple way: the conversation holds the text.
  if (outcome.kind === "answer" && outcome.empty && history(run).length) return null;
  last.delete(session.id);
  last.set(session.id, { task, sources: work.sources.length ? work.sources : (previous?.sources ?? []) });
  if (last.size > KEPT) last.delete(last.keys().next().value!);
  return outcome;
}

/** What the harness could not settle is said in the conversation, never inside the work. */
export function sayDoubts(run: Run, outcome: Outcome): void {
  const open = "findings" in outcome ? outcome.findings.filter((f) => f.severity !== "minor").map((f) => f.note) : [];
  const said = new Set([...outcome.notes, ...open].map((note) => note[run.locale]));
  for (const sentence of [...said].slice(0, 5)) run.live.note(sentence);
}

export function piecesToBlocks(outcome: Outcome): Block[] {
  if (outcome.kind !== "document" && outcome.kind !== "email") return [];
  return outcome.pieces.filter((p) => p.text.trim()).map((piece): Block => {
    const base = { id: newId("b"), runs: runsOf(piece.text.trim()), author: "cocoon" as const };
    if (piece.kind === "heading") return { ...base, type: "heading", level: piece.level === 1 ? 1 : piece.level === 3 ? 3 : 2 };
    if (piece.kind === "list_item") return { ...base, type: "list_item", ordered: piece.ordered ?? false, indent: 0 };
    return { ...base, type: piece.kind };
  });
}

/** What the harness read, as a passage of the product: the words quoted, and the paragraphs they stand in. */
function quoted(sources: Source[], passage: Read, quote: string, open?: Source): Passage | null {
  const source = passage.doc === OPEN_TEXT ? open : sources.find((_, i) => id(i) === passage.doc);
  if (!source) return null;
  const at = passage.place.kind === "paragraph" ? source.passages[passage.place.n - 1] : undefined;
  const found = at && (at.text.includes(quote) || at.text.includes(passage.text)) ? at : source.passages.find((p) => p.text.includes(quote) || p.text.includes(passage.text));
  if (!found) return null;
  const text = quote || passage.text;
  const from = Math.max(0, found.text.indexOf(text));
  const all = found.starts ?? [];
  const starts = all.filter((_, i) => (all[i + 1]?.at ?? Infinity) > from && all[i]!.at < from + text.length).map(({ at: start, location }) => ({ at: Math.max(0, start - from), location }));
  return { text, starts, citation: { ...found.citation, location: starts[0]?.location ?? found.citation.location, excerpt: text.replace(found.head ?? "", "").trim() } };
}

/** An answer on the right. Any other result is given as words when it comes where an answer was due. */
export function giveAnswer(run: Run, outcome: Outcome, given: Source[], open?: Source): void {
  // A second question brings no file: it is answered from those of the first.
  const sources = given.length ? given : (last.get(run.session.id)?.sources ?? []);
  if (outcome.kind === "answer") {
    // The numbers in the words follow the list of citations, from 1.
    const passages: Passage[] = [];
    for (const c of outcome.citations) {
      const passage = passages[c.n - 1] ?? quoted(sources, c.passage, c.quote, open);
      if (passage) passages[c.n - 1] = passage;
    }
    const filter = new CitationFilter(passages, sources.flatMap((source) => source.passages));
    run.live.say(filter.push(outcome.text.replace(/ ?\[(\d{1,3})\]/g, " [$1]")) + filter.end());
    cite(run, filter.used);
  } else if (outcome.kind === "cells") run.live.say(outcome.cells.map((c) => `${c.sheet}!${c.ref} ${c.formula}`).join("\n"));
  else if (outcome.kind === "slides") run.live.say([outcome.title, ...outcome.slides.map((s) => [`**${s.title}**`, ...s.bullets.map((b) => `- ${b}`)].join("\n"))].join("\n\n"));
  else run.live.say([outcome.kind === "email" ? outcome.subject : outcome.kind === "document" && outcome.pieces[0]?.text !== outcome.title ? outcome.title : "", ...outcome.pieces.map((p) => p.text)].filter(Boolean).join("\n\n"));
  sayDoubts(run, outcome);
}
