import type { Evidence, Finding, Kit, Piece, Recipe, Shape, Task } from "../types.js";
import { anew, briefOf, joined, notesOf, omissions, orderOf, pick, piecesOf, prepare, settle, show, step, termsLine, write, type Ask } from "./work.js";
import { part, SAY } from "./words.js";

interface Section { title: string; ids: number[] }

/** `Title | 1, 3`: a section and the passages it rests on. */
const outlineShape = (count: number): Shape<Section[]> => ({
  grammar: 'root ::= line ("\\n" line){1,5}\nline ::= [^|\\n]{3,70} " | " id (", " id){0,5}\nid ::= [1-9] [0-9]?',
  parse(text) {
    const found = text.split("\n").flatMap((line): Section[] => {
      const [title = "", ids = ""] = line.split(" | ");
      const known = ids.split(",").map(Number).filter((n) => n >= 1 && n <= count);
      return title.trim() && known.length ? [{ title: title.replace(/^[\s#\d.-]+/, "").trim(), ids: [...new Set(known)] }] : [];
    });
    return found.length >= 2 ? found : undefined;
  },
  maxTokens: 220,
});

async function outlineOf(task: Task, evidence: Evidence, kit: Kit): Promise<Section[]> {
  const fr = task.out === "fr";
  const rule = fr
    ? "Faites le plan : de 2 à 6 parties. Une ligne par partie : le titre, puis | et les numéros des passages utiles.\nExemple : Résultats de l’année | 2, 3"
    : "Make the outline: 2 to 6 parts. One line for each part: the title, then | and the numbers of the passages it uses.\nExample: Results of the year | 2, 3";
  const sections = await step(kit, SAY.outline, () => pick(kit, task, "extract", joined(evidence.prompt, orderOf(task), rule), outlineShape(evidence.passages.length)));
  if (!sections) return [];
  // A passage no part asked for goes to the last one: nothing the person gave is lost in silence.
  const used = new Set(sections.flatMap((s) => s.ids));
  const left = evidence.passages.map((_, i) => i + 1).filter((n) => !used.has(n));
  sections.at(-1)?.ids.push(...left);
  return sections;
}

const HONEST = {
  en: "Say only what the notes and the request give. Write [to fill in] for a missing name, date or amount. No comment before or after.",
  fr: "Dites seulement ce que donnent les notes et la demande. Écrivez [à compléter] pour un nom, une date ou un montant qui manque. Aucun commentaire avant ou après.",
};

const FORM = {
  letter: {
    en: "Write the letter: greeting, short paragraphs, closing. Start with the greeting.",
    fr: "Écrivez la lettre : appel, paragraphes courts, salutation. Commencez par l’appel.",
  },
  report: {
    en: "Write the text in Markdown. First line: # and a title. Then short paragraphs, the conclusion first.",
    fr: "Écrivez le texte en Markdown. Première ligne : # et un titre. Puis des paragraphes courts, la conclusion d’abord.",
  },
};

/** The title leaves the body: it names the document. */
function titled(pieces: Piece[], fallback: string): { title: string; pieces: Piece[] } {
  const first = pieces[0];
  if (first?.kind !== "heading" || first.level !== 1) return { title: fallback, pieces };
  return { title: first.text, pieces };
}

const nameOf = (task: Task): string => (task.kind === "letter" ? { en: "Letter", fr: "Lettre" } : { en: "Report", fr: "Rapport" })[task.out];

async function atOnce(task: Task, evidence: Evidence, kit: Kit): Promise<Piece[]> {
  const form = task.kind === "letter" ? FORM.letter[task.out] : FORM.report[task.out];
  const prompt = joined(notesOf(evidence, task.out), orderOf(task), [form, HONEST[task.out], termsLine(evidence, task.out)].filter(Boolean).join("\n"));
  const ask: Ask = { kind: "write", prompt, maxTokens: 800 };
  const draft = await step(kit, SAY.writing, () => write(kit, task, ask));
  const verdict = await step(kit, SAY.checking, () => settle(kit, draft, briefOf(kit, task, evidence), anew(kit, task, ask)));
  return show(kit, piecesOf(verdict.text, verdict));
}

async function byParts(task: Task, sections: Section[], evidence: Evidence, kit: Kit): Promise<Piece[]> {
  const fr = task.out === "fr";
  const pieces: Piece[] = [];
  const titles = sections.map((s) => s.title).join(" · ");
  for (const [i, section] of sections.entries()) {
    const mine: Evidence = { ...evidence, passages: section.ids.flatMap((n) => evidence.passages[n - 1] ?? []) };
    const rule = fr
      ? `Plan : ${titles}\nÉcrivez seulement la partie « ${section.title} », en un ou deux paragraphes courts, sans titre.`
      : `Outline: ${titles}\nWrite only the part “${section.title}”, in one or two short paragraphs, without a title.`;
    const prompt = joined(notesOf(mine, task.out), `${fr ? "Demande :" : "Request:"} ${task.input.request}`, `${rule}\n${HONEST[task.out]}`);
    const inside: Task = { ...task, limits: [], demands: [] };
    const ask: Ask = { kind: "write", prompt, maxTokens: 360 };
    const verdict = await step(kit, part(i + 1, sections.length), async () => settle(kit, await write(kit, task, ask), briefOf(kit, inside, evidence), anew(kit, task, ask)));
    pieces.push(...show(kit, piecesOf(`## ${section.title}\n\n${verdict.text.replace(/^#+ .*\n+/, "")}`, verdict)));
  }
  return pieces;
}

export const letter: Recipe = {
  kinds: ["letter", "report"],
  async run(task, kit) {
    const evidence = await prepare(kit, task);
    const sections = task.tier === "careful" && task.kind === "report" && evidence.passages.length > 3 ? await outlineOf(task, evidence, kit) : [];
    const made = sections.length ? await byParts(task, sections, evidence, kit) : await atOnce(task, evidence, kit);
    const { title, pieces } = titled(made, nameOf(task));
    const findings: Finding[] = pieces.flatMap((p) => p.findings);
    return { kind: "document", title, pieces, findings, notes: omissions(evidence) };
  },
};
