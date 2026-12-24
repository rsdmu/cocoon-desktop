import type { Evidence, GenerateResult, Kit, Recipe, Shape, Task } from "../types.js";
import { grouped, stretchesOf, wordsOf } from "./blocks.js";
import { briefOf, joined, limitsLine, notesOf, omissions, orderOf, pick, prepare, settle, step, termsLine, write } from "./work.js";
import { NOTE, part, SAY } from "./words.js";

interface Point { kind: "D" | "O" | "T" | "I" | "?"; text: string }

/** `D: …` a decision, `O:` who does what, `T:` a deadline, `I:` a fact that matters, `?:` still open. */
const points: Shape<Point[]> = {
  grammar: 'root ::= line ("\\n" line){0,9}\nline ::= [DOTI?] ": " [^\\n]{3,180}',
  parse(text) {
    const found = text.split("\n").flatMap((line): Point[] => {
      const [, kind, said] = line.trim().match(/^([DOTI?]): (.{3,})$/) ?? [];
      return kind && said ? [{ kind: kind as Point["kind"], text: said.trim() }] : [];
    });
    return found.length ? found : undefined;
  },
  maxTokens: 520,
};

const NAMES: Record<Task["out"], Record<Point["kind"], string>> = {
  en: { D: "Decision", O: "Who does what", T: "Deadline", I: "Fact", "?": "Still open" },
  fr: { D: "Décision", O: "Qui fait quoi", T: "Échéance", I: "Fait", "?": "À préciser" },
};

/** A long text, part by part: the summary is then written from the points, never from other summaries. */
async function pointsOf(task: Task, parts: string[], kit: Kit): Promise<string> {
  const fr = task.out === "fr";
  const kept = new Map<string, Point>();
  for (const [i, text] of parts.entries()) {
    const rule = fr
      ? "Relevez ce que dit ce texte, une ligne par point, sans rien ajouter.\nD: une décision\nO: qui fait quoi\nT: une échéance\nI: un fait important\n?: ce qui reste à décider"
      : "List what this text says, one line for each point, adding nothing.\nD: a decision\nO: who does what\nT: a deadline\nI: an important fact\n?: what is still open";
    const found = await step(kit, parts.length > 1 ? part(i + 1, parts.length) : SAY.extracting, () => pick(kit, task, "extract", joined(`<<<\n${text}\n>>>`, rule), points));
    const known = new Set(kit.evidence.facts(text, kit.evidence.detect(text), "source").map((f) => f.key));
    for (const point of found ?? []) {
      // A point with a figure or a date that its own text does not hold is dropped.
      const invented = kit.evidence.facts(point.text, task.out, "source").some((f) => f.certain && !known.has(f.key));
      if (!invented) kept.set(point.text.toLowerCase(), point);
    }
  }
  return [...kept.values()].map((p) => `- ${NAMES[task.out][p.kind]}${fr ? " " : ""}: ${p.text}`).join("\n");
}

function materialFor(task: Task, evidence: Evidence, list: string): string {
  return list ? `${task.out === "fr" ? "Points relevés :" : "Points found:"}\n${list}` : notesOf(evidence, task.out);
}

export const summary: Recipe = {
  kinds: ["summary"],
  async run(task, kit) {
    const stretches = stretchesOf(task);
    if (!stretches.length) return { kind: "answer", text: NOTE.nothing[task.out], citations: [], findings: [], notes: [] };
    const evidence = await prepare(kit, task);
    const long = wordsOf(stretches) > 450;
    const parts = long ? grouped(stretches, 350).map((group) => group.map((s) => s.text).join("\n")) : [];
    const list = long ? await pointsOf(task, parts, kit) : "";
    // Points come from every part, so nothing was left unread, whatever the retrieval kept.
    const notes = list ? [] : omissions(evidence);

    const fr = task.out === "fr";
    const rule = fr
      ? "Commencez par l’essentiel. Dites les décisions, les responsables et les échéances qui sont dans le texte. Si un responsable ou une échéance manque, dites qu’il reste à préciser. N’ajoutez ni avis, ni calcul, ni tableau, ni commentaire. Une information remplacée par une plus récente ne compte plus."
      : "Start with what matters most. Give the decisions, the people in charge and the deadlines that are in the text. If a person or a deadline is missing, say it is still to be set. Add no opinion, no calculation, no table, no comment. Something replaced by a later update no longer counts.";
    const size = task.limits.length ? limitsLine(task) : fr ? "Longueur : au plus cinq phrases courtes." : "Length: at most five short sentences.";
    const prompt = joined(materialFor(task, evidence, list), orderOf({ ...task, limits: [] }), [rule, termsLine(evidence, task.out), size].filter(Boolean).join("\n"));
    const draft: GenerateResult = await step(kit, SAY.writing, () => write(kit, task, { kind: "write", prompt, maxTokens: 420 }));
    const brief = briefOf(kit, task, evidence);
    if (list) {
      const text = parts.join("\n");
      brief.sources.push({ n: brief.sources.length, text });
      brief.facts = [...brief.facts, ...kit.evidence.facts(text, kit.evidence.detect(text), "source")];
    }
    const verdict = await step(kit, SAY.checking, () => settle(kit, draft, brief));
    kit.io.emit({ type: "delta", text: verdict.text });
    return { kind: "answer", text: verdict.text, citations: [], findings: verdict.findings, notes };
  },
};
