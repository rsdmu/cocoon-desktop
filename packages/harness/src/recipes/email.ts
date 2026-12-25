import { lines } from "../model/grammar.js";
import type { Evidence, Kit, Lang, Recipe, Task } from "../types.js";
import { briefOf, joined, notesOf, omissions, orderOf, pick, piecesOf, prepare, settle, show, step, write } from "./work.js";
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

const LAST = "best(?: regards| wishes)?|(?:kind|warm|warmest) regards|regards|sincerely|yours truly|(?:bien |très )?cordialement|bien à vous|salutations(?: distinguées)?";
const isClosing = (line: string): boolean => new RegExp(`^(?:${LAST}|thanks|thank you|merci|au plaisir)[\\s,.!]*$`, "i").test(line.trim());
/** Words that stand alone on their line only at the end of a message. « Thank you, » does with its comma. */
const ENDS = new RegExp(`^[\\s>*_]*(?:(?:${LAST})[\\s,.!*_]*|(?:thanks|thank you|merci)[ *_]*,[\\s*_]*)$`, "i");
/** The words of the order, copied in front of the part they ask for. */
const LABEL = /^[ *_]*(?:closing|greeting|salutation|formule de fin)[ \u00a0*_]*:[ *_]*\n*/gim;
const AFTERWORD = /^[\s*_]*p\.? ?-?s\b/i;

const NAME_WORD = /^(?:\p{Lu}[\p{L}'’.-]*|de|du|des|la|le|les|of|the|and|et|&)$/u;

/** A name and nothing else: a few words with a capital, no figure, no end of sentence. */
function isName(line: string): boolean {
  const words = line.replace(/[*_]/g, "").replace(/,\s*$/, "").trim().split(/[\s,]+/);
  return words.length <= 6 && !/[.!?:;]\s*$/.test(line) && words.every((w) => NAME_WORD.test(w)) && /^\p{Lu}/u.test(words[0]!);
}

const bare = (text: string): string => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** Whether a part of this line stands in the person's words or their notes, word for word. */
const isKnown = (line: string, given: string): boolean => line.split(",").some((part) => bare(part).trim() !== "" && bare(given).includes(bare(part)));

/** « [Your name] », « **[Signature / Service] ** »: to fill in, but the person signs by themselves. « [to confirm] » stays. */
const isBlank = (line: string): boolean => /^[\s*_(]*\[(?!to confirm|à confirmer)[^\]]{2,60}\][\s*_).]*$/i.test(line);

/** Takes the made-up name off the end. A sentence is never taken off: a missing one is not seen, a wrong name is. */
function unnamed(text: string, given: string): string {
  const all = text.replace(/,[ \t]*Cocoon[.*_ \t]*$/, (found) => (isKnown("Cocoon", given) ? found : ",")).split("\n");
  const closing = all.findLastIndex((line, i) => i >= all.length - 5 && isClosing(line));
  let end = all.length;
  while (end > 0) {
    const line = all[end - 1]!;
    const own = isBlank(line) || /^[\s*_]*cocoon[\s*_.]*$/i.test(line);
    if (line.trim() && (isKnown(line, given) || isClosing(line) || !(own || (closing >= 0 && end - 1 > closing && isName(line))))) break;
    end -= 1;
  }
  return all.slice(0, end).join("\n").trimEnd();
}

/** The names under the last words that stand in what the person gave: « Ana Roy », then « Library Director ». */
function namesOf(lines: string[], given: string): string[] {
  const end = lines.findIndex((line, i) => !isKnown(line, given) || !(isName(line) || (i > 0 && line.length < 80 && !/[.!?:]\s*$/.test(line))));
  return end < 0 ? lines : lines.slice(0, end);
}

/**
 * The end of the email: the signature the person gave, or only a name that stands in their words or notes.
 * Under its last words a small model goes on: a made-up service, remarks on what it was asked, the email a
 * second time. Of all that, only a postscript is for the reader.
 */
function signed(body: string, task: Task, given: string): string {
  const { signature } = task.input;
  const own = signature ? `${signature.closing}\n${signature.name}` : "";
  const all = body.replace(LABEL, "").trimEnd().split("\n");
  const at = all.findIndex((line) => ENDS.test(line) || (signature?.closing && line.trim() === signature.closing.trim()));
  if (at > 0) {
    const under = all.slice(at + 1).filter((line) => line.trim());
    const after = under.find((line) => AFTERWORD.test(line));
    return [all.slice(0, at).join("\n").trimEnd(), own || [all[at], ...namesOf(under, given)].join("\n"), after].filter(Boolean).join("\n\n");
  }
  const text = unnamed(all.join("\n"), given);
  if (!own) return text;
  const lines = text.split("\n");
  const last = lines.findLastIndex((line, i) => i >= lines.length - 4 && isClosing(line));
  return `${(last > 0 ? lines.slice(0, last) : lines).join("\n").trimEnd()}\n\n${own}`;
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
    const draft = await step(kit, SAY.writing, () => write(kit, task, { kind: "write", prompt, maxTokens: 480 }));
    const { subject, body } = subjectOf(draft.text);

    // The subject has its own field: the message is checked without it.
    const plain: Task = { ...task, limits: task.limits.filter((l) => l.of !== "subject") };
    const brief = briefOf(kit, plain, evidence, { questions });
    const given = [task.input.request, ...evidence.passages.map((p) => p.text)].join("\n");
    const checked = await step(kit, SAY.checking, () => settle(kit, { ...draft, text: signed(body, task, given) }, brief));
    // A text revised as a whole may have been given a new end. A doubt about words that are gone is gone.
    const text = signed(checked.text, task, given);
    const verdict = { ...checked, text, findings: checked.findings.filter(({ span }) => !span || text.includes(checked.text.slice(span.start, span.end))) };
    const title = subject && !kit.checks.verify(subject, { ...brief, questions: [], task: { ...brief.task, limits: [], demands: [] } }).some((f) => f.severity === "critical") ? kit.checks.polish(subject, brief).trim() : await subjectFor(verdict.text, plain, kit);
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
