import type { Again, Brief, ChecksPort, Finding, Finish, LocalModel, Shape, Span, TaskKind, Verdict } from "../types.js";
import type { Reader } from "./index.js";
import { cleared, isDoubt } from "./judge.js";
import { inPlaceOf } from "../model/grammar.js";
import { agrees, placed } from "./match.js";
import { finding, fold, holding, overlap, place, stems } from "./text.js";
import { typography } from "./typography.js";

type Tools = Parameters<ChecksPort["settle"]>[3];
interface Parts { polish: ChecksPort["polish"]; verify: ChecksPort["verify"]; reader: Reader }
interface State { text: string; brief: Brief; findings: Finding[]; /** The model never finished this text; only a new one lifts that. */ cut?: Finding }

const ROUNDS = 2;
const PER_ROUND = 4;
const JUDGED = 6;
const BUDGET_MS = 25_000;
const WEIGHT = { critical: 100, major: 10, minor: 1 };
/** Where a sentence can go without leaving a hole; a translation keeps every one. */
const CAN_LOSE: TaskKind[] = ["email", "reply", "letter", "report", "summary", "docqa", "ask"];

const score = (findings: Finding[]): number => findings.reduce((n, f) => n + WEIGHT[f.severity], 0);
const serious = (f: Finding): boolean => f.severity !== "minor";
const critical = (findings: Finding[]): number => findings.filter((f) => f.severity === "critical").length;
const name = (f: Finding): string => `${f.check}|${f.note.en}`;
const splice = (text: string, span: Span, by: string): string => text.slice(0, span.start) + by + text.slice(span.end);

class Settling {
  private readonly verdicts = new Map<string, boolean>();
  private asked = 0;
  /** Words of the draft as it came: what every later text is held against. */
  words = 0;
  private readonly started = Date.now();
  constructor(private readonly parts: Parts, private readonly model: LocalModel, private readonly signal: AbortSignal) {}

  get late(): boolean { return Date.now() - this.started > BUDGET_MS; }

  /** The findings that stand: each doubt is put to the model once, and only so many times. */
  async look(text: string, brief: Brief): Promise<Finding[]> {
    const kept: Finding[] = [];
    for (const f of this.parts.verify(text, brief)) {
      if (!isDoubt(f)) { kept.push(f); continue; }
      const key = `${f.ask.kind}|${f.ask.claim}|${f.ask.evidence}`;
      let founded = this.verdicts.get(key);
      if (founded === undefined && this.asked < JUDGED && !this.late) {
        this.asked++;
        const p = await cleared(this.model, f.ask, this.signal);
        founded = p < 0.35 ? true : p > 0.65 ? false : undefined;
        if (founded !== undefined) this.verdicts.set(key, founded);
      }
      if (founded) kept.push(f);
      // Neither sure nor cleared: the person is told, the text is left alone.
      else if (founded === undefined) kept.push({ ...f, severity: f.severity === "critical" ? "major" : "minor", remedy: "tell" });
    }
    return kept;
  }

  async state(text: string, brief: Brief, cut?: Finding): Promise<State> {
    const findings = await this.look(text, brief);
    return cut ? { text, brief, findings: [cut, ...findings], cut } : { text, brief, findings };
  }

  async ask(system: string, content: string, seed: number, shape: Shape<string>): Promise<string | undefined> {
    const result = await this.model.generate({ messages: [{ role: "system", content: system }, { role: "user", content }], kind: "rewrite", maxTokens: shape.maxTokens, think: false, seed, ...(seed > 1 ? { sampling: { temperature: 0.5 } } : {}), shape, signal: this.signal });
    // An answer that fills its line was cut by the grammar: what it holds is not a sentence.
    return result.finish === "stop" ? shape.parse(result.text) : undefined;
  }
}

/** What code can put right alone, from the end so that the places stay true. */
async function byCode(run: Settling, now: State, polish: Parts["polish"]): Promise<State> {
  const fixes = now.findings.filter((f) => f.remedy === "code" && f.span && f.fix !== undefined).sort((a, b) => b.span!.start - a.span!.start);
  if (!fixes.length) return now;
  let text = now.text;
  let { pairs } = now.brief;
  let limit = Infinity;
  for (const { span, fix } of fixes) {
    if (span!.end > limit) continue;
    limit = span!.start;
    const old = text.slice(span!.start, span!.end);
    const cut = fix === "" && /[ \t]/.test(text[span!.start - 1] ?? "") ? { start: span!.start - 1, end: span!.end } : span!;
    const at = pairs?.findIndex((p) => p.draft && holding([{ start: text.indexOf(p.draft), end: text.indexOf(p.draft) + p.draft.length }], span!)) ?? -1;
    if (at >= 0) pairs = pairs!.map((p, i) => (i === at ? { ...p, draft: p.draft.replace(old, () => fix!) } : p));
    text = splice(text, cut, fix!);
  }
  const next = await run.state(polish(text, now.brief), { ...now.brief, ...(pairs ? { pairs } : {}) }, now.cut);
  return score(next.findings) < score(now.findings) ? next : now;
}

const TONGUE = { en: "Canadian English", fr: "Québec French" };
/** The source sentence for a pair; otherwise the few that speak of the same thing. */
function support(reader: Reader, now: State, sentence: string, wanted: string): string {
  const pair = now.brief.pairs?.find((p) => p.draft && (p.draft.includes(sentence) || sentence.includes(p.draft)));
  if (pair) return pair.source;
  const words = stems(`${sentence} ${wanted}`);
  return now.brief.sources.flatMap((s) => reader.sentences(s.text))
    .map((text, i) => ({ text, i, near: overlap(words, stems(text)) }))
    .sort((a, b) => b.near - a.near).slice(0, 5).sort((a, b) => a.i - b.i).map((s) => s.text).join("\n");
}

/** Two sentences that differ only by their source number say the same. */
const uncited = (sentence: string): string => fold(sentence.replace(/\s*\[\d+\]/g, "")).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** « Request: move it to Friday »: an order copied into the text it is about. */
function repeatsRequest(reader: Reader, fresh: string, old: string, brief: Brief): boolean {
  const orders = brief.sources.filter((s) => s.n === 0).flatMap((s) => reader.sentences(s.text)).map(uncited).filter((s) => s.split(" ").length >= 5);
  return orders.some((order) => uncited(fresh).includes(order) && !uncited(old).includes(order));
}

const LINE_MARK = /^\s*(?:(?:[-*•]|\d+[.)])\s+|#+\s+)/;

async function oneSentence(run: Settling, now: State, target: Finding, parts: Parts, round: number): Promise<State | null> {
  const spans = place(now.text, parts.reader.sentences(now.text));
  const at = spans.findIndex((s) => holding([s], target.span!));
  if (at < 0) return null;
  const span = spans[at];
  const old = now.text.slice(span.start, span.end);
  const reasons = now.findings.filter((f) => f.span && serious(f) && holding([span], f.span)).map((f) => `- ${f.note[now.brief.task.out]}`);
  const near = (i: number): string => (spans[i] ? now.text.slice(spans[i].start, spans[i].end) : "");
  const system = `You correct one sentence in ${TONGUE[now.brief.task.out]}. Use only what the source says. Keep the tone and the length. Reply with the corrected sentence and nothing else.`;
  const content = [
    `Source:\n${support(parts.reader, now, old, target.note.en)}`,
    near(at - 1) && `Sentence before: ${near(at - 1)}`,
    // The second time the wrong sentence is left out, or a small model copies it again.
    round === 1 ? `Sentence to correct: ${old}` : `Write the sentence that belongs here, true to the source.`,
    near(at + 1) && `Sentence after: ${near(at + 1)}`,
    `To correct:\n${reasons.join("\n")}`,
  ].filter(Boolean).join("\n\n");
  const reply = await run.ask(system, content, round, inPlaceOf(old.replace(LINE_MARK, ""), now.brief.task.out));
  if (!reply) return null;
  const mark = LINE_MARK.exec(old)?.[0] ?? "";
  const cites = [...old.matchAll(/\s*\[\d+\]/g)].map((m) => m[0]).join("");
  let fresh = parts.polish(reply, now.brief).replace(LINE_MARK, "").split("\n")[0].trim();
  if (!/^[«“"]/.test(old.slice(mark.length))) fresh = fresh.replace(/^[«“"][\s\u00a0]*([^«»“”"]*?)[\s\u00a0]*[»”"]$/, "$1");
  if (cites && !/\[\d+\]/.test(fresh)) fresh = fresh.replace(/([.!?…]*)$/, `${cites}$1`);
  if (!fresh || mark + fresh === old) return null;
  if (repeatsRequest(parts.reader, fresh, old, now.brief)) return null;
  // Out of ideas, a model says the sentence beside it again.
  if (spans.some((s, i) => i !== at && uncited(now.text.slice(s.start, s.end)) === uncited(fresh))) return null;
  const pairs = now.brief.pairs?.map((p) => (p.draft.includes(old) ? { ...p, draft: p.draft.replace(old, () => mark + fresh) } : old.includes(p.draft) && p.draft ? { ...p, draft: mark + fresh } : p));
  return run.state(splice(now.text, span, mark + fresh), { ...now.brief, ...(pairs ? { pairs } : {}) }, now.cut);
}

/** A new draft, from the same request. The model never sees the faults of the last one: shown a list of them, a small model writes about it. */
async function redraft(run: Settling, now: State, parts: Parts, round: number, again: Again): Promise<State | null> {
  const reply = await again(round + 1, [...new Set(now.findings.flatMap((f) => f.missing ?? []))].slice(0, 6));
  const text = parts.polish(reply.text, now.brief);
  if (!text) return null;
  let { pairs } = now.brief;
  if (pairs?.length) {
    const sentences = pairs.length === 1 ? [text] : parts.reader.sentences(text);
    // Without the same count nobody can say which sentence answers which: the checks would go blind.
    if (sentences.length !== pairs.length) return null;
    pairs = pairs.map((p, i) => ({ ...p, draft: sentences[i] }));
  }
  return run.state(text, { ...now.brief, ...(pairs ? { pairs } : {}) }, FINISH[reply.finish]);
}

const wordsIn = (text: string): number => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

/** An empty text has no fault: without this, « Revised text: » wins against a real answer. */
function gutted(run: Settling, next: State, now: State): boolean {
  const asked = now.cut || now.findings.some((f) => f.check === "length");
  return wordsIn(next.text) < Math.min(run.words * (asked ? 0.2 : 0.5), wordsIn(now.text));
}

/** Better means fewer and lighter findings, and not one critical finding that was not there. */
function better(run: Settling, next: State, now: State, target?: Finding): boolean {
  if (gutted(run, next, now)) return false;
  if (score(next.findings) >= score(now.findings) || critical(next.findings) > critical(now.findings)) return false;
  const before = new Set(now.findings.map(name));
  return !next.findings.some((f) => (f.severity === "critical" && !before.has(name(f))) || (target && name(f) === name(target)));
}

/** A false claim nobody could mend leaves the text, when the text can stand without it. */
async function removeFalse(run: Settling, now: State, parts: Parts): Promise<State> {
  if (!CAN_LOSE.includes(now.brief.task.kind)) return now;
  for (let i = 0; i < PER_ROUND; i++) {
    const spans = place(now.text, parts.reader.sentences(now.text));
    const bad = now.findings.find((f) => f.span && f.severity === "critical" && (f.check === "action" || f.check === "new-fact") && f.remedy === "sentence");
    const span = bad?.span && holding(spans, bad.span);
    if (!span || spans.length < 3) return now;
    const next = await run.state(parts.polish(splice(now.text, span, "").replace(/ {2,}/g, " ").replace(/\n[ \t]*(?:[-*•]|\d+[.)])[ \t]*(?=\n|$)/g, ""), now.brief), now.brief, now.cut);
    if (!better(run, next, now)) return now;
    const gone = finding("removed", "minor", "tell", { en: `A sentence was removed. ${bad!.note.en}`, fr: `Une phrase a été retirée. ${bad!.note.fr}` });
    now = { ...next, findings: [...next.findings, gone] };
  }
  return now;
}

const CAN_TRIM: TaskKind[] = ["summary", "shorten", "docqa", "ask"];
/** Still too long after the model tried: the sentences that carry the least go, whole, until the rest fits. */
async function trim(run: Settling, now: State, parts: Parts): Promise<State> {
  const tooLong = (text: string): boolean => parts.verify(text, now.brief).some((f) => f.check === "length");
  if (!CAN_TRIM.includes(now.brief.task.kind) || !now.brief.task.limits.some((l) => l.of !== "subject" && l.max !== undefined) || !tooLong(now.text)) return now;
  const lang = now.brief.task.out;
  const wanted = now.brief.facts.filter((f) => now.brief.required.includes(f.key));
  const source = stems(now.brief.sources.map((s) => s.text).join(" "));
  const worth = (sentence: string): number => {
    const facts = placed(parts.reader, sentence, lang).map((p) => p.fact);
    return wanted.filter((w) => facts.some((f) => agrees(f, w))).length * 10 + facts.length * 2 + overlap(stems(sentence), source);
  };
  let text = now.text;
  for (let spans = place(text, parts.reader.sentences(text)); spans.length > 1 && tooLong(text); spans = place(text, parts.reader.sentences(text))) {
    const least = spans.map((span) => ({ span, worth: worth(text.slice(span.start, span.end)) })).sort((a, b) => a.worth - b.worth)[0].span;
    text = splice(text, least, "").replace(/ {2,}/g, " ").replace(/\n[ \t]*(?:[-*•]|\d+[.)])[ \t]*(?=\n|$)/g, "").replace(/\n +/g, "\n").trim();
  }
  const next = await run.state(text, now.brief, now.cut);
  return score(next.findings) < score(now.findings) && critical(next.findings) <= critical(now.findings) ? next : now;
}

const FINISH: Partial<Record<Finish, Finding>> = {
  length: finding("broken", "critical", "resample", { en: "The text was cut before its end.", fr: "Le texte a été coupé avant la fin." }),
  loop: finding("broken", "critical", "resample", { en: "The text repeated itself.", fr: "Le texte se répétait." }),
  runaway: finding("broken", "critical", "resample", { en: "The text did not stop.", fr: "Le texte ne s’arrêtait pas." }),
  timeout: finding("broken", "critical", "resample", { en: "The text took too long and is not complete.", fr: "Le texte a pris trop de temps et n’est pas complet." }),
};

async function round(run: Settling, start: State, parts: Parts, n: number, again: Tools["again"]): Promise<State> {
  let now = await byCode(run, start, parts.polish);
  const sentences = Math.max(1, parts.reader.sentences(now.text).length);
  const wrong = now.findings.filter((f) => serious(f) && f.remedy === "sentence");
  if (again && (now.findings.some((f) => serious(f) && f.remedy === "resample") || (wrong.length > 2 && wrong.length > sentences * 0.4))) {
    const next = await redraft(run, now, parts, n, again);
    if (next && better(run, next, now)) now = await byCode(run, next, parts.polish);
  }
  const tried = new Set<string>();
  for (let i = 0; i < PER_ROUND && !run.late; i++) {
    const target = now.findings.find((f) => serious(f) && f.remedy === "sentence" && f.span && !tried.has(name(f)));
    if (!target) break;
    tried.add(name(target));
    const next = await oneSentence(run, now, target, parts, n);
    if (next && better(run, next, now, target)) now = next;
  }
  return now;
}

/** Cut in the middle of a sentence and nothing better came: the whole sentences are shown, and the person is told. */
async function whole(run: Settling, now: State): Promise<State> {
  const end = Math.max(0, ...[...now.text.matchAll(/[.!?…](?:\s?\[\d+\])*[)»”"]*(?=\s|$)/g)].map((m) => m.index + m[0].length));
  return end < now.text.length && wordsIn(now.text.slice(0, end)) * 2 > wordsIn(now.text) ? run.state(now.text.slice(0, end), now.brief, now.cut) : now;
}

/** Polish, check, mend at most twice, and give back the best text ever seen with what is still in doubt. */
export async function settle(draft: string, brief: Brief, finish: Finish, tools: Tools, parts: Parts): Promise<Verdict> {
  const run = new Settling(parts, tools.model, tools.signal);
  const pairs = brief.pairs?.map((p) => ({ ...p, draft: typography(p.draft, brief.task.out).trim() }));
  const text = parts.polish(draft, brief);
  run.words = wordsIn(text);
  const own = pairs ? { ...brief, pairs } : brief;
  const cut = FINISH[finish];
  let now: State = { text, brief: own, findings: [], ...(cut ? { cut } : {}) };
  let rounds = 0;
  try {
    now = await run.state(text, own, cut);
    while (rounds < ROUNDS && !run.late && now.findings.some((f) => serious(f) && f.remedy !== "tell")) {
      rounds++;
      now = await round(run, now, parts, rounds, tools.again);
    }
    if (now.cut) now = await whole(run, now);
    // A repair can bring back a sentence that was already there: code has the last word.
    now = await byCode(run, await trim(run, await removeFalse(run, now, parts), parts), parts.polish);
  } catch (error) {
    if (tools.signal.aborted) throw error;
    // The model failed while mending: the draft stands, with everything code can see in it.
    now.findings = [...(now.cut ? [now.cut] : []), ...parts.verify(now.text, now.brief)];
  }
  const status = critical(now.findings) ? "unverified" : now.findings.some((f) => serious(f) || f.check === "removed") ? "usable" : "clean";
  return { text: now.text, findings: now.findings, status, rounds };
}
