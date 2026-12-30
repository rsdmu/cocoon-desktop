import { sourceIds } from "../model/grammar.js";
import { turnsNot } from "../check/negation.js";
import type { Evidence, Finding, Kit, Piece, Recipe, Task, TaskKind, Verdict } from "../types.js";
import { countWords, fold } from "../understand/words.js";
import { grouped, noText, stretchesOf, wordsOf, type Stretch } from "./blocks.js";
import { isClosing, isGreeting } from "./ending.js";
import { inOneLine, inside, noMore } from "./inside.js";
import { briefOf, findingsOf, joined, keysOf, omissions, orderOf, pick, piece, prepare, roomFor, settle, show, step, write } from "./work.js";
import { part, SAY } from "./words.js";

const WHOLE_STYLE = /\b(?:tone|ton|formal|formel\w*|warm\w*|friendl\w*|clear\w*|polish|improve|am[ée]lior\w*|clair\w*|chaleureu\w*|rewrite|r[ée][ée]cri\w*|reformul\w*|rephrase|reword|tutoie\w*|vouvoie\w*|firm\w*|plus ferme|polite\w*|polie?|softer|douce?|casual|professional\w*|professionnel\w*)\b/i;

function ruleOf(task: Task, target: string): string {
  const fr = task.out === "fr";
  const facts = fr ? "Gardez les noms, les chiffres, les dates et les conditions tels quels. N’ajoutez aucune information." : "Keep names, figures, dates and conditions as they are. Add no information.";
  const only = fr ? "Écrivez seulement le nouveau texte." : "Write only the new text.";
  switch (task.kind) {
    case "correct":
      return fr ? `Corrigez l’orthographe, la grammaire et la ponctuation. Ne changez rien d’autre. ${only}` : `Correct spelling, grammar and punctuation. Change nothing else. ${only}`;
    case "simplify":
      return fr ? `Utilisez des mots courants et des phrases courtes. ${facts} ${only}` : `Use everyday words and short sentences. ${facts} ${only}`;
    case "shorten":
      return fr ? `Dites la même chose en moins de mots${target}, en phrases complètes. ${facts} ${only}` : `Say the same in fewer words${target}, in full sentences. ${facts} ${only}`;
    default:
      return `${facts} ${only}`;
  }
}

const BLANK = /^\W*\[[^\]]*\]\W*$/;
/** Fewer words than this say one thing: a greeting, an address, « Regards, », a point of a list. */
const LEAST: Partial<Record<TaskKind, number>> = { shorten: 12, simplify: 6, correct: 2 };
const TONE_LEAST = 4;

/** What there is to change in an open text. Asked to shorten « [your name] », a small model talks about it, and that would be read as the new text. */
function worked(task: Task, stretches: Stretch[]): Stretch[] {
  const least = LEAST[task.kind] ?? (WHOLE_STYLE.test(task.input.request) ? TONE_LEAST : 0);
  if (!least) return stretches;
  const kept = stretches.filter(({ text }) => !BLANK.test(text) && countWords(text) >= least && (task.kind === "correct" || !(isGreeting(text) || isClosing(text))));
  return kept.length ? kept : stretches;
}

/** « 60 words at most » for the whole is shared between the parts, each by its length. « Shorter » alone gives the model an aim, and no limit to be held to. */
function shareOf(task: Task, text: string, all: number, still: number): { line: string; limit: number | null } {
  if (task.kind !== "shorten") return { line: "", limit: null };
  const asked = task.limits.find((l) => l.of === "words" && l.max);
  const words = countWords(text);
  const limit = asked && "max" in asked && asked.max ? Math.max(6, Math.floor((Math.max(0, asked.max - still) * words) / Math.max(1, all))) : null;
  const aim = Math.max(5, Math.floor((limit ?? words * 0.6) * 0.9));
  return { line: task.out === "fr" ? ` (au plus ${aim} mots)` : ` (at most ${aim} words)`, limit };
}

const fence = (task: Task, text: string): string => `${task.out === "fr" ? "Texte :" : "Text:"}\n<<<\n${text}\n>>>`;

/** « Add the date » touches one block: the model says which, the others are not sent again. */
async function touched(task: Task, stretches: Stretch[], kit: Kit): Promise<Stretch[]> {
  if (task.kind !== "rewrite" || stretches.length < 3 || task.input.target?.selected?.length || WHOLE_STYLE.test(task.input.request)) return stretches;
  const ids = stretches.map((_, i) => String(i + 1));
  const list = stretches.map((s, i) => `${i + 1}: ${s.text.slice(0, 220)}`).join("\n");
  const ask = task.out === "fr" ? `Demande : ${task.input.request}\nQuels paragraphes faut-il changer? Donnez leurs numéros.` : `Request: ${task.input.request}\nWhich paragraphs must change? Give their numbers.`;
  const found = await pick(kit, task, "choose", joined(list, ask), sourceIds(ids, Math.min(ids.length, 6), task.out));
  const kept = stretches.filter((_, i) => found?.includes(String(i + 1)));
  return kept.length ? kept : stretches;
}

/** One text in, one text out, held to the facts it came with. */
async function changed(task: Task, text: string, all: number, evidence: Evidence, kit: Kit, still = 0): Promise<Verdict> {
  const share = shareOf(task, text, all, still);
  const whole = countWords(text) >= all;
  const source = kit.evidence.facts(text, kit.evidence.detect(text), "source");
  const leavesOut = task.demands.some((d) => d.verb === "exclude");
  const kept = whole ? task.limits : [];
  const limits: Task["limits"] = share.limit ? [...kept.filter((l) => l.of !== "words"), { of: "words", max: share.limit }] : kept;
  const mine: Task = { ...task, limits };
  const prompt = joined(fence(task, text), task.kind === "correct" ? "" : orderOf({ ...mine, limits: share.line ? [] : mine.limits }), ruleOf(task, share.line));
  const line = Boolean(task.input.target) && inOneLine(text, task.input.request);
  const draft = await write(kit, task, { kind: "rewrite", prompt, maxTokens: roomFor(text), ...(line ? { inPlaceOf: text } : {}) });
  // The paragraph as it was is better than a remark on it, or the half of one.
  const asItWas: Verdict = { text, findings: [], status: "usable", rounds: 0 };
  const first = line ? inside(draft.text, text, task.input.request) : draft.text;
  if (first === null || (line && draft.finish !== "stop")) return asItWas;
  // What the person asks to leave out may be a figure: then a missing fact is no fault.
  const brief = briefOf(kit, mine, evidence, { required: leavesOut ? [] : keysOf(source) });
  if (!brief.sources.some((s) => s.text === text)) brief.sources.push({ n: brief.sources.length, text });
  brief.facts = [...brief.facts, ...source];
  const verdict = await settle(kit, { ...draft, text: first }, brief);
  // A correction that rewrites is not a correction: the first text is safer.
  if (task.kind === "correct" && (turnsNot(text, verdict.text) || drift(text, verdict.text) > 0.35)) return { ...verdict, text, findings: [], status: "usable" };
  if (!line) return verdict;
  const words = noMore(inside(verdict.text, text, task.input.request) ?? "", text, task.input.request);
  return words ? { ...verdict, text: words } : asItWas;
}

/** « J’ai reçu » and « Jai recu »: the same letters. Accents, apostrophes and hyphens are what a correction puts right. */
const bare = (text: string): string => fold(text).replace(/œ/g, "oe").replace(/(?<=\p{L})['’-](?=\p{L})/gu, "");

/** The least letters to put in, take out or change to go from one to the other, for each letter of the longer. */
function lettersApart(before: string, after: string): number {
  const [a, b] = [before, after].map((text) => text.replace(/[^\p{L}\d]/gu, "")) as [string, string];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next.push(Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]! / Math.max(1, a.length, b.length);
}

/** Of a text no longer than this, a few mistakes are a good part of the words: its letters are held to each other too. */
const SHORT = 400;

/** The share of words that are not in the other text, spelling put aside by their first letters. */
function drift(before: string, after: string): number {
  const [a, b] = [bare(before), bare(after)];
  const stems = (text: string): string[] => (text.match(/\p{L}+/gu) ?? []).map((w) => w.slice(0, 3));
  const known = new Set(stems(a));
  const now = stems(b);
  const words = now.length ? now.filter((w) => !known.has(w)).length / now.length : 1;
  return Math.max(a.length, b.length) > SHORT ? words : Math.min(words, lettersApart(a, b));
}

export const rewrite: Recipe = {
  kinds: ["rewrite", "shorten", "simplify", "correct"],
  async run(task, kit) {
    const stretches = stretchesOf(task);
    if (!stretches.length) return noText(task);
    const evidence = await prepare(kit, task);
    const notes = omissions(evidence);
    const all = wordsOf(stretches);

    if (task.input.target) {
      const mine = await touched(task, worked(task, stretches), kit);
      const moving = task.kind === "shorten" ? wordsOf(mine) : all;
      const pieces: Piece[] = [];
      for (const [i, stretch] of mine.entries()) {
        const verdict = await step(kit, mine.length > 1 ? part(i + 1, mine.length) : SAY.writing, () => changed(task, stretch.text, moving, evidence, kit, all - moving));
        const longer = task.kind === "shorten" && countWords(verdict.text) >= countWords(stretch.text);
        if (longer || verdict.text.trim() === stretch.text.trim()) continue;
        pieces.push(...show(kit, [piece(verdict.text, verdict, stretch.kind, stretch.blockId ? { blockId: stretch.blockId } : {})]));
      }
      return { kind: "edit", pieces, findings: findingsOf(pieces), notes };
    }

    const groups = grouped(stretches, Math.max(kit.model.profile.wordsPerPiece, 80));
    const texts: string[] = [];
    const findings: Finding[] = [];
    for (const [i, group] of groups.entries()) {
      const text = group.map((s) => s.text).join("\n\n");
      const verdict = await step(kit, groups.length > 1 ? part(i + 1, groups.length) : SAY.writing, () => changed(task, text, all, evidence, kit));
      texts.push(verdict.text);
      findings.push(...verdict.findings);
      kit.io.emit({ type: "delta", text: `${i ? "\n\n" : ""}${verdict.text}` });
    }
    return { kind: "answer", text: texts.join("\n\n"), citations: [], findings, notes };
  },
};
