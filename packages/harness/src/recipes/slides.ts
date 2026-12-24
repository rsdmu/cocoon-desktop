import type { Recipe, Shape } from "../types.js";
import { briefOf, joined, notesOf, omissions, orderOf, prepare, settle, step, termsLine, pick } from "./work.js";
import { SAY } from "./words.js";

interface Slide { title: string; bullets: string[] }

function read(text: string): Slide[] {
  const slides: Slide[] = [];
  for (const line of text.split("\n").map((l) => l.trim())) {
    const title = line.match(/^#+\s+(.+)$/)?.[1];
    const bullet = line.match(/^[-*•]\s+(.+)$/)?.[1];
    if (title) slides.push({ title, bullets: [] });
    else if (bullet) slides.at(-1)?.bullets.push(bullet);
  }
  return slides.filter((s) => s.bullets.length);
}

const deck: Shape<string> = {
  grammar: 'root ::= slide ("\\n" slide){1,7}\nslide ::= "# " [^\\n]{3,60} ("\\n- " [^\\n]{3,110}){2,5}',
  parse: (text) => (read(text).length ? text : undefined),
  maxTokens: 900,
};

export const slides: Recipe = {
  kinds: ["slides"],
  async run(task, kit) {
    const evidence = await prepare(kit, task);
    const fr = task.out === "fr";
    const rule = fr
      ? "Écrivez les diapositives. Chaque titre commence par « # » et dit l’idée en huit mots au plus. Dessous, de 2 à 5 puces courtes. Dites seulement ce que donnent les notes et la demande."
      : "Write the slides. Each title starts with “# ” and says the idea in at most eight words. Under it, 2 to 5 short bullets. Say only what the notes and the request give.";
    const prompt = joined(notesOf(evidence, task.out), orderOf(task), [rule, termsLine(evidence, task.out)].filter(Boolean).join("\n"));
    const text = (await step(kit, SAY.writing, () => pick(kit, task, "write", prompt, deck))) ?? "";
    const brief = briefOf(kit, { ...task, limits: [] }, evidence);
    const settled = text ? await step(kit, SAY.checking, () => settle(kit, { text, finish: "stop", usage: { prompt: 0, output: 0 } }, brief)) : null;
    // A repair that broke the layout is worth less than the slides it came from.
    const mended = read(settled?.text ?? "");
    const made = mended.length ? mended : read(text);
    return { kind: "slides", title: made[0]?.title ?? "", slides: made, notes: [...omissions(evidence), ...(settled?.findings ?? []).filter((f) => f.severity !== "minor").map((f) => f.note)] };
  },
};
