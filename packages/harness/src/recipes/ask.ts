import type { Recipe } from "../types.js";
import { anew, briefOf, joined, limitsLine, notesOf, prepare, settle, step, write, type Ask } from "./work.js";
import { SAY } from "./words.js";

/** A plain question: one call, a short answer, no source claimed. What was given is read all the same. */
export const ask: Recipe = {
  kinds: ["ask"],
  async run(task, kit) {
    const evidence = await prepare(kit, task);
    const fr = task.out === "fr";
    const rule = fr ? "Répondez directement, en quelques phrases courtes. Si vous n’êtes pas certain, dites-le." : "Answer directly, in a few short sentences. If you are not certain, say so.";
    const ask: Ask = { kind: "write", prompt: joined(notesOf(evidence, task.out), task.input.request, rule, limitsLine(task)), maxTokens: 500 };
    const draft = await step(kit, SAY.answering, () => write(kit, task, { ...ask, stream: true }));
    const verdict = await settle(kit, draft, briefOf(kit, task, evidence), anew(kit, task, ask));
    return { kind: "answer", text: verdict.text, citations: [], findings: verdict.findings, notes: [] };
  },
};
