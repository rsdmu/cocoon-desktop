import { paragraph, sourceIds } from "../model/grammar.js";
import type { Evidence, Kit, Outcome, Passage, Recipe, Task } from "../types.js";
import { anew, briefOf, joined, limitsLine, omissions, pick, plain, prepare, settle, step, write, type Ask } from "./work.js";
import { NOTE, SAY } from "./words.js";

type Citations = Extract<Outcome, { kind: "answer" }>["citations"];

const bag = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);

function overlap(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const word of a) if (b.has(word)) n += 1;
  return n / Math.max(1, a.size);
}

/** The passages the question rests on. With three or fewer, reading them all is safer than choosing. */
async function chosen(task: Task, evidence: Evidence, kit: Kit): Promise<number[]> {
  const all = evidence.passages.map((_, i) => i + 1);
  if (all.length <= 3) return all;
  const prompt = joined(evidence.prompt, task.out === "fr" ? `Question : ${task.input.request}\nQuels passages y répondent? Donnez leurs numéros.` : `Question: ${task.input.request}\nWhich passages answer it? Give their numbers.`);
  const ids = await pick(kit, task, "choose", prompt, sourceIds(all.map(String), Math.min(4, all.length)));
  const kept = (ids ?? []).map(Number).filter((n) => all.includes(n));
  return kept.length ? kept : all;
}

/** They ask for a list, a table, one thing under another or several paragraphs: the answer keeps its lines. */
const LINES = /(?<!\p{L})(?:lists?|listes?|bullets?|puces?|tables?|tableaux?|steps?|étapes?|paragraphs|paragraphes|columns?|colonnes?|lines?|lignes?|number them|numbered|numérot\p{L}*|énumèr\p{L}*|énumér\p{L}*|enumerate|itemi[sz]e|(?:point|step) by (?:point|step)|(?:point|étape) par (?:point|étape))(?!\p{L})/iu;
/** Three sentences with their figures; more when several things are asked. */
const roomOf = (task: Task): number => 600 + 200 * Math.min(3, Math.max(0, task.demands.length - 1));

/** Up to this length a passage is shown whole: an excerpt cut too short proves nothing. */
const SHOWN_WHOLE = 400;

/** The part of a passage that holds what was said: its figures first, then its words. Always one piece, copied as it is. */
function excerpt(passage: string, said: string, kit: Kit): string {
  if (passage.length <= SHOWN_WHOLE) return passage.trim();
  const figures = new Set(said.replace(/\[\d+\]/g, "").match(/\d+(?:[.,:\u00a0]\d+)*/g) ?? []);
  const words = bag(said);
  const parts = kit.evidence.sentences(passage).map((s) => ({ s, score: overlap(bag(s), words) }));
  const best = Math.max(...parts.map((p) => p.score));
  const held = parts.filter(({ s, score }) => score === best || (s.match(/\d+(?:[.,:\u00a0]\d+)*/g) ?? []).some((n) => figures.has(n)));
  const [first, last] = [held[0], held.at(-1)];
  if (!first || !last) return passage.trim();
  const start = passage.indexOf(first.s);
  return passage.slice(start, passage.indexOf(last.s, start) + last.s.length).trim();
}

/** Quotes are copied by code from the passage, never by the model. */
function cited(text: string, passages: Passage[], kit: Kit): { text: string; citations: Citations } {
  const citations: Citations = [];
  const cite = (n: number, said: string): void => {
    const passage = passages[n - 1];
    if (passage) citations.push({ n, passage, quote: excerpt(passage.text, said, kit) });
  };
  const said = new Map<number, string>();
  for (const sentence of kit.evidence.sentences(text)) for (const [, n] of sentence.matchAll(/\[(\d{1,2})\]/g)) said.set(Number(n), `${said.get(Number(n)) ?? ""} ${sentence}`);
  for (const [n, sentences] of said) cite(n, sentences);
  if (citations.length || !passages.length) return { text, citations };
  // No number written: the one passage that holds the words of the answer.
  const words = bag(text);
  const best = passages.map((p, i) => ({ n: i + 1, score: overlap(words, bag(p.text)) })).sort((a, b) => b.score - a.score)[0];
  if (!best || best.score < 0.3) return { text, citations };
  cite(best.n, text);
  return { text: `${text.trimEnd()} [${best.n}]`, citations };
}

export const docqa: Recipe = {
  kinds: ["docqa"],
  async run(task, kit) {
    const evidence = await prepare(kit, task);
    const notes = omissions(evidence);
    const nothing: Outcome = { kind: "answer", text: NOTE.notFound[task.out], citations: [], findings: [], notes };
    if (evidence.coverage === "none" || !evidence.passages.length) return nothing;

    const ids = await step(kit, SAY.choosing, () => chosen(task, evidence, kit));
    const fr = task.out === "fr";
    const only = ids.length < evidence.passages.length ? (fr ? `Servez-vous des passages ${ids.map((n) => `[${n}]`).join(", ")}.` : `Use passages ${ids.map((n) => `[${n}]`).join(", ")}.`) : "";
    const rule = fr
      ? "Répondez d’abord à la question, en trois phrases au plus, avec les passages seulement. Après chaque fait, écrivez le numéro de son passage, comme [1]. Si les passages ne répondent pas, dites-le en une phrase, puis donnez ce qu’ils disent de plus proche, avec son numéro. S’ils parlent de tout autre chose, écrivez seulement : NONE"
      : "Answer the question first, in three sentences at most, from the passages only. After each fact, write the number of its passage, like [1]. If the passages do not answer, say so in one sentence, then give the closest thing they do say, with its number. If they are about something else entirely, write only: NONE";
    const several = task.demands.length > 1 ? (fr ? "Répondez à chaque point de la question." : "Answer every point of the question.") : "";
    const prompt = joined(evidence.prompt, `Question${fr ? " " : ""}: ${task.input.request}`, [rule, only, several, limitsLine(task)].filter(Boolean).join("\n"));
    const inLines = LINES.test(task.input.request) || task.limits.some((l) => l.of === "bullets" || l.of === "paragraphs");
    const ask: Ask = { kind: "write", prompt, maxTokens: 440, shape: inLines ? plain(task) : paragraph(roomOf(task), task.out) };
    const draft = await step(kit, SAY.answering, () => write(kit, task, ask));
    if (/^\W*NONE\b/.test(draft.text)) return nothing;

    const verdict = await step(kit, SAY.checking, () => settle(kit, draft, briefOf(kit, task, evidence), anew(kit, task, ask)));
    // Better a plain sentence than an answer whose figures are nowhere in the documents.
    const text = verdict.text.replace(/\s*\bNONE\b\.?/g, "").trim();
    if (!text) return nothing;
    const answer = cited(text, evidence.passages, kit);
    kit.io.emit({ type: "delta", text: answer.text });
    return { kind: "answer", ...answer, findings: verdict.findings, notes };
  },
};
