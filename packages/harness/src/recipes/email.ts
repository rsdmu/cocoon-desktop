import { lines } from "../model/grammar.js";
import type { Evidence, Kit, Lang, Recipe, Task } from "../types.js";
import { countWords } from "../understand/words.js";
import { anew, briefOf, joined, notesOf, omissions, orderOf, pick, piecesOf, plain, prepare, settle, show, step, write, type Ask } from "./work.js";
import { NOTE, SAY } from "./words.js";

const CONFIRM: Record<Lang, string> = { en: "[to confirm]", fr: "[à confirmer]" };

/** Every question of the sender gets its line: what the notes say, or « [to confirm] ». */
async function answersFor(task: Task, evidence: Evidence, questions: string[], kit: Kit): Promise<string[]> {
  if (!questions.length) return [];
  const fr = task.out === "fr";
  const list = questions.map((q, i) => `${i + 1}: ${q}`).join("\n");
  const prompt = joined(
    notesOf(evidence, task.out),
    `${fr ? "Ce que veut dire la personne :" : "What the person wants to say:"} ${task.input.request}`,
    `${fr ? "Questions reçues :" : "Questions received:"}\n${list}`,
    fr
      ? "Pour chaque question, écrivez la réponse de la personne en une ligne, seulement si elle est donnée plus haut. Sinon, écrivez NONE.\nExemple : « Le stationnement est-il gratuit? », rien là-dessus → NONE"
      : "For each question, write the person's answer in one line, only if it is given above. If not, write NONE.\nExample: “Is parking free?”, nothing about it → NONE",
  );
  const rows = await pick(kit, task, "extract", prompt, lines(questions.map((_, i) => String(i + 1)), 220));
  return questions.map((q, i) => {
    const said = rows?.[i]?.text ?? "NONE";
    return `${q} → ${/\bNONE\b/i.test(said) ? CONFIRM[task.out] : said}`;
  });
}

/** « Subject: … » apart from the message, whatever the model put around it. */
function subjectOf(text: string): { subject: string; body: string } {
  const found = text.match(/^[\s*#]*(?:subject|objet)[ \u00a0]*\*{0,2}[ \u00a0]*:[ \u00a0]*\*{0,2}[ ]*(.+?)\**[ ]*$/im);
  if (!found || found.index === undefined || !found[1]) return { subject: "", body: text.trim() };
  return { subject: found[1].trim(), body: text.slice(found.index + found[0].length).trim() };
}

const isClosing = (line: string): boolean =>
  /^(?:best(?: regards| wishes)?|(?:kind|warm) regards|regards|sincerely|thanks|thank you|yours truly|(?:bien |très )?cordialement|merci|bien à vous|au plaisir|salutations(?: distinguées)?)[\s,.!]*$/i.test(line.trim());

/** « [Your name] », « [Nom de l’organisme] »: Cocoon has nothing to put there. */
const PLACEHOLDER = /^[\s*_]*\[[^\]\d][^\]]{0,60}\][\s*_]*$/;
const NAME_WORD = /^(?:\p{Lu}[\p{L}'’.-]*|de|du|des|la|le|les|of|the|and|et|&)$/u;

/** Under « Cordialement, » stand names, a title, a number to call, a P.S.: a long line there is no longer the email. */
function ended(text: string): string {
  const all = text.split("\n");
  const closing = all.findIndex((line, i) => i > 0 && isClosing(line) && !/^\s*(?:thank|merci)/i.test(line));
  if (closing < 0) return text;
  const under = all.slice(closing + 1).filter((line) => !PLACEHOLDER.test(line));
  const stray = under.findIndex((line) => countWords(line) > 9 && !/^\s*(?:p\.?\s?-?\s?s|n\.?\s?b)\b/i.test(line));
  return [...all.slice(0, closing + 1), ...(stray < 0 ? under : under.slice(0, stray))].join("\n").trimEnd();
}

/** A name and nothing else: a few words with a capital, no figure, no end of sentence. */
function isName(line: string): boolean {
  const words = line.replace(/[*_]/g, "").replace(/,\s*$/, "").trim().split(/[\s,]+/);
  return words.length <= 6 && !/[.!?:;]\s*$/.test(line) && words.every((w) => NAME_WORD.test(w)) && /^\p{Lu}/u.test(words[0]!);
}

/** Takes the made-up name off the end. A sentence is never taken off: a missing one is not seen, a wrong name is. */
function unnamed(text: string, given: string): string {
  const known = given.toLowerCase();
  const isKnown = (line: string): boolean => line.replace(/[*_]/g, "").split(",").some((part) => part.trim() && known.includes(part.trim().toLowerCase().replace(/\.$/, "")));
  const all = text.replace(/,[ \t]*Cocoon[.*_ \t]*$/, (found) => (isKnown("Cocoon") ? found : ",")).split("\n");
  const closing = all.findLastIndex((line, i) => i >= all.length - 5 && isClosing(line));
  let end = all.length;
  while (end > 0) {
    const line = all[end - 1]!;
    const own = /^[\s*_]*cocoon[\s*_.]*$/i.test(line);
    if (line.trim() && (isKnown(line) || isClosing(line) || !(own || (closing >= 0 && end - 1 > closing && isName(line))))) break;
    end -= 1;
  }
  return all.slice(0, end).join("\n").trimEnd();
}

/** Closes with the signature the person gave. Without one, only a name that stands in their words or their notes is kept. */
function signed(body: string, task: Task, given: string): string {
  const kept = ended(body);
  const { signature } = task.input;
  if (!signature) return unnamed(kept, given);
  const all = kept.split("\n");
  const at = all.findLastIndex((line, i) => i >= all.length - 4 && isClosing(line));
  const open = (at > 0 ? all.slice(0, at) : all).join("\n").trimEnd();
  return `${open}\n\n${signature.closing}\n${signature.name}`;
}

export const email: Recipe = {
  kinds: ["email", "reply"],
  async run(task, kit) {
    const evidence = await prepare(kit, task);
    const fr = task.out === "fr";
    const questions = task.kind === "reply" ? [...new Set(evidence.facts.filter((f) => (f.kind === "question" || f.kind === "request") && f.from === "source").map((f) => f.sentence.trim()))].slice(0, 6) : [];
    const points = questions.length ? await step(kit, SAY.questions, () => answersFor(task, evidence, questions, kit)) : [];
    const answers = points.length ? `${fr ? "Répondez à chaque question, avec ces réponses :" : "Answer each question, with these answers:"}\n${points.join("\n")}` : "";
    const rule = fr
      ? "Écrivez le courriel que la personne enverra elle-même, à la première personne. Première ligne : « Objet : » et l’objet. Puis une salutation, le message court, une formule de fin. Dites seulement ce qui est demandé ou noté : aucune raison, promesse, date ou nom de plus."
      : "Write the email the person will send, in the first person. First line: “Subject:” and the subject. Then a greeting, a short message, a closing. Say only what is asked or noted: no added reason, promise, date or name.";
    const prompt = joined(notesOf(evidence, task.out), orderOf(task), answers, rule);
    const ask: Ask = { kind: "write", prompt, maxTokens: 480, shape: plain(task, "", fr ? "Objet : " : "Subject: ") };
    const draft = await step(kit, SAY.writing, () => write(kit, task, ask));
    const { subject } = subjectOf(draft.text);
    const given = [task.input.request, ...evidence.passages.map((p) => p.text)].join("\n");
    const message = (text: string): string => signed(subjectOf(text).body, task, given);

    // The subject has its own field: the message is checked without it.
    const inside: Task = { ...task, limits: task.limits.filter((l) => l.of !== "subject") };
    const brief = briefOf(kit, inside, evidence, { questions });
    const verdict = await step(kit, SAY.checking, () => settle(kit, { ...draft, text: message(draft.text) }, brief, anew(kit, task, ask, message)));
    const title = subject && !kit.checks.verify(subject, { ...brief, questions: [], task: { ...brief.task, limits: [], demands: [] } }).some((f) => f.severity === "critical") ? kit.checks.polish(subject, brief).trim() : await subjectFor(verdict.text, inside, kit);
    const pieces = show(kit, piecesOf(verdict.text, verdict));
    const notes = omissions(evidence);
    if (verdict.text.includes(CONFIRM[task.out])) notes.push(NOTE.toConfirm);
    return { kind: "email", subject: title, pieces, findings: verdict.findings, notes };
  },
};

async function subjectFor(body: string, task: Task, kit: Kit): Promise<string> {
  const fr = task.out === "fr";
  const prompt = joined(body, fr ? "Écrivez l’objet de ce courriel, en huit mots au plus." : "Write the subject of this email, in eight words at most.");
  const rows = await pick(kit, task, "write", prompt, lines([fr ? "Objet" : "Subject"], 90));
  return rows?.[0]?.text.replace(/[.\s]+$/, "") ?? "";
}
