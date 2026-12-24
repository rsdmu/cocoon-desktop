import type { Recipe } from "../types.js";
import { briefOf, joined, limitsLine, prepare, settle, step, write } from "./work.js";
import { SAY } from "./words.js";

/** A plain question: one call, a short answer, no source claimed. */
export const ask: Recipe = {
  kinds: ["ask"],
  async run(task, kit) {
    const evidence = await prepare(kit, task);
    const fr = task.out === "fr";
    const rule = fr ? "Répondez directement, en quelques phrases courtes. Si vous n’êtes pas certain, dites-le." : "Answer directly, in a few short sentences. If you are not certain, say so.";
    const draft = await step(kit, SAY.answering, () => write(kit, task, { kind: "write", prompt: joined(task.input.request, rule, limitsLine(task)), maxTokens: 500, stream: true }));
    const verdict = await settle(kit, draft, briefOf(kit, task, evidence));
    return { kind: "answer", text: verdict.text, citations: [], findings: verdict.findings, notes: [] };
  },
};
