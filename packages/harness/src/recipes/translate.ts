import type { Evidence, Finding, GenerateResult, Kit, Lang, Piece, Recipe, Task, TermHit, Verdict } from "../types.js";
import { lines } from "../model/grammar.js";
import { countWords } from "../understand/words.js";
import { stretchesOf } from "./blocks.js";
import { briefOf, findingsOf, joined, keysOf, limitsLine, omissions, pick, piece, prepare, roomFor, settle, show, step, termsLine, write } from "./work.js";
import { NOTE, part, SAY } from "./words.js";

/** One or two short sentences: enough to understand, too little to forget one. `lead`: what stands before it, kept as it is. */
interface Unit { lead: string; text: string }

const LIST_MARK = /^\s*(?:\d{1,3}[.)]|[a-z]\)|[-*•–])\s+/i;

/** Line by line, so that a list stays a list. A line cut in the middle of a sentence is put back together first. */
function unitsOf(text: string, kit: Kit): Unit[] {
  const units: Unit[] = [];
  let gap = "";
  for (const line of text.replace(/([^\s.!?:;])[ \t]*\n(?=\p{Ll})/gu, "$1 ").split("\n")) {
    const mark = LIST_MARK.exec(line)?.[0] ?? "";
    let lead = gap + mark;
    let last: Unit | undefined;
    for (const sentence of kit.evidence.sentences(line.slice(mark.length)).map((s) => s.trim()).filter(Boolean)) {
      if (last && countWords(last.text) < 6 && countWords(sentence) < 25) last.text = `${last.text} ${sentence}`;
      else units.push(last = { lead, text: sentence });
      lead = " ";
    }
    gap = last ? "\n" : `${gap}\n`;
  }
  return units.length ? units : [{ lead: "", text }];
}

const EXAMPLE: Record<Lang, string> = { fr: "Exemple : Do not freeze. → Ne pas congeler.", en: "Example: Ne pas congeler. → Do not freeze." };

function promptFor(unit: string, around: { all: string; before: string }, terms: TermHit[], task: Task): string {
  const fr = task.out === "fr";
  const context = around.all === unit ? "" : `${fr ? "Texte complet, pour comprendre :" : "Whole text, to understand it:"}\n<<<\n${around.all}\n>>>`;
  const before = around.before ? `${fr ? "Déjà traduit :" : "Already translated:"} ${around.before}` : "";
  const demands = `${fr ? "Demande de la personne :" : "The person's request:"} ${task.input.request}`;
  const rule = fr
    ? `Traduisez en français du Québec, avec des mots naturels, seulement cette phrase. Gardez les chiffres, les unités, les négations et les conditions. ${EXAMPLE.fr}`
    : `Translate into Canadian English, in natural words, only this sentence. Keep figures, units, negations and conditions. ${EXAMPLE.en}`;
  return joined(context, demands, before, joined(rule, termsLine({ terms }, task.out)).replace(/\n\n/g, "\n"), `${fr ? "Phrase :" : "Sentence:"} ${unit}`);
}

const TOGETHER = { units: 8, chars: 1200 };

/** Every sentence in one call, a numbered line for each: they are understood together, and none runs on into the next. */
async function linesOf(units: string[], terms: TermHit[], task: Task, kit: Kit): Promise<string[] | undefined> {
  if (units.length > TOGETHER.units || units.join("").length > TOGETHER.chars || units.some((u) => u.includes("\n"))) return undefined;
  const fr = task.out === "fr";
  const ids = units.map((_, i) => String(i + 1));
  const rule = fr
    ? "Traduisez chaque ligne en français, avec des mots naturels et le ton demandé. Gardez les chiffres, les unités, les négations et les conditions. Écrivez une ligne pour chaque numéro, et rien d’autre."
    : "Translate each line into English, in natural words and the tone asked for. Keep figures, units, negations and conditions. Write one line for each number, and nothing else.";
  const prompt = joined(`${fr ? "Demande de la personne :" : "The person's request:"} ${task.input.request}`, units.map((u, i) => `${ids[i]}: ${u}`).join("\n"), [rule, termsLine({ terms }, task.out)].filter(Boolean).join("\n"));
  const marks = ["*", "`"].filter((mark) => !units.some((u) => u.includes(mark))).join("");
  const rows = await pick(kit, task, "translate", prompt, lines(ids, Math.max(...units.map((u) => u.length)) * 2 + 80, marks));
  return rows?.map((row) => row.text);
}

const wordsIn = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** A model that corrects itself leaves both tries: « Parking lot is free. Parking is free. » for one sentence. The last one stays. */
function onceEach(source: string, draft: string, kit: Kit): string {
  const said = kit.evidence.sentences(draft);
  let extra = said.length - kit.evidence.sentences(source).length;
  const kept = said.filter((sentence, i, all) => {
    const [mine, next] = [wordsIn(sentence), wordsIn(all[i + 1] ?? "")];
    const shared = [...mine].filter((w) => next.has(w)).length;
    if (extra <= 0 || mine.size < 3 || shared < Math.max(mine.size, next.size) * 0.8) return true;
    extra -= 1;
    return false;
  });
  return kept.length === said.length ? draft : kept.join(" ");
}

interface Translated { text: string; pairs: Array<{ source: string; draft: string }>; findings: Finding[]; flagged: boolean; /** Translated as one text: nothing to smooth. */ whole?: boolean }

async function translated(task: Task, text: string, evidence: Evidence, kit: Kit): Promise<Translated> {
  const from = kit.evidence.detect(text);
  // A paragraph already in the right language is left alone.
  if (from === task.out) return { text, pairs: [], findings: [], flagged: false };
  const pairs: Translated["pairs"] = [];
  const findings: Finding[] = [];
  let flagged = false;
  const inside: Task = { ...task, limits: [], demands: [] };
  const units = unitsOf(text, kit);
  const together = await linesOf(units.map((u) => u.text), kit.evidence.terms(text, from, task.out, task.input.terms ?? []), task, kit);
  for (const [i, { text: unit }] of units.entries()) {
    const terms = kit.evidence.terms(unit, from, task.out, task.input.terms ?? []);
    const prompt = promptFor(unit, { all: text, before: pairs.at(-1)?.draft ?? "" }, terms, task);
    const draft: Pick<GenerateResult, "text" | "finish"> = together
      ? { text: together[i]!, finish: "stop" }
      : await write(kit, task, { kind: "translate", prompt, maxTokens: roomFor(unit, 2), inPlaceOf: unit });
    const source = kit.evidence.facts(unit, from, "source");
    const brief = briefOf(kit, inside, evidence, { required: keysOf(source), terms, pairs: [{ source: unit, draft: draft.text.trim() }] });
    brief.facts = [...brief.facts, ...source];
    const verdict = await settle(kit, draft, brief);
    pairs.push({ source: unit, draft: onceEach(unit, verdict.text.trim(), kit) });
    findings.push(...verdict.findings);
    flagged ||= verdict.status === "unverified";
  }
  return { text: pairs.map((p, i) => units[i]!.lead + p.draft).join(""), pairs, findings, flagged, whole: Boolean(together) };
}

const weight = (findings: Finding[]): number => findings.reduce((n, f) => n + (f.severity === "critical" ? 100 : f.severity === "major" ? 10 : 1), 0);

/** Makes the sentences read as one text, or a shape the person asked for. Kept only if no check gets worse. */
async function smoothed(task: Task, source: string, now: Translated, evidence: Evidence, kit: Kit): Promise<Translated> {
  const fr = task.out === "fr";
  const shaped = task.limits.some((l) => l.of !== "subject");
  const rule = shaped
    ? (fr ? "Mettez ce texte dans la forme demandée. Gardez toutes les informations. Écrivez seulement le texte." : "Put this text in the form asked for. Keep all the information. Write only the text.")
    : (fr ? "Améliorez l’enchaînement et les accords de cette traduction. Gardez le sens et chaque information. Écrivez seulement le texte." : "Make this translation read smoothly. Keep the meaning and every piece of information. Write only the text.");
  const prompt = joined(`${fr ? "Traduction :" : "Translation:"}\n<<<\n${now.text}\n>>>`, shaped ? `${fr ? "Demande :" : "Request:"} ${task.input.request}` : "", [rule, limitsLine(task), termsLine(evidence, task.out)].filter(Boolean).join("\n"));
  const draft: GenerateResult = await write(kit, task, { kind: "rewrite", prompt, maxTokens: roomFor(now.text), ...(shaped ? {} : { inPlaceOf: now.text }) });
  if (draft.finish !== "stop") return now;
  const facts = kit.evidence.facts(source, kit.evidence.detect(source), "source");
  const brief = briefOf(kit, task, evidence, { required: keysOf(facts), pairs: [{ source, draft: draft.text.trim() }] });
  brief.facts = [...brief.facts, ...facts];
  const text = kit.checks.polish(draft.text, brief);
  const before = kit.checks.verify(now.text, { ...brief, pairs: [{ source, draft: now.text }] });
  const after = kit.checks.verify(text, { ...brief, pairs: [{ source, draft: text }] });
  // A smoother text that lost a third of its words lost something else too.
  const thin = !shaped && countWords(text) < countWords(now.text) * 0.75;
  return thin || weight(after) > weight(before) ? now : { ...now, text, findings: after };
}

const verdictOf = (done: Translated): Pick<Verdict, "findings" | "status"> => ({ findings: done.findings, status: done.flagged ? "unverified" : "clean" });

export const translate: Recipe = {
  kinds: ["translate"],
  async run(task, kit) {
    const stretches = stretchesOf(task);
    if (!stretches.length) return { kind: "answer", text: NOTE.nothing[task.out], citations: [], findings: [], notes: [] };
    const evidence = await prepare(kit, task);
    const notes = omissions(evidence);
    const pieces: Piece[] = [];
    const texts: Translated[] = [];
    for (const [i, stretch] of stretches.entries()) {
      let done = await step(kit, stretches.length > 1 ? part(i + 1, stretches.length) : SAY.translating, () => translated(task, stretch.text, evidence, kit));
      if (!done.whole && done.pairs.length > 2 && task.input.target) done = await step(kit, SAY.smoothing, () => smoothed({ ...task, limits: [] }, stretch.text, done, evidence, kit));
      texts.push(done);
      if (task.input.target && done.pairs.length) pieces.push(...show(kit, [piece(done.text, verdictOf(done), stretch.kind, stretch.blockId ? { blockId: stretch.blockId } : {})]));
    }
    if (task.input.target) return { kind: "edit", pieces, findings: findingsOf(pieces), notes };

    const source = stretches.map((s) => s.text).join("\n\n");
    let whole: Translated = { text: texts.map((t) => t.text).join("\n\n"), pairs: texts.flatMap((t) => t.pairs), findings: texts.flatMap((t) => t.findings), flagged: texts.some((t) => t.flagged) };
    const shaped = task.limits.some((l) => l.of !== "subject");
    if (shaped || (texts.some((t) => !t.whole) && whole.pairs.length > 2 && countWords(source) < 250)) whole = await step(kit, SAY.smoothing, () => smoothed(task, source, whole, evidence, kit));
    kit.io.emit({ type: "delta", text: whole.text });
    return { kind: "answer", text: whole.text, citations: [], findings: whole.findings, notes };
  },
};
