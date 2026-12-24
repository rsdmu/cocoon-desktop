import type { ChecksPort, EvidencePort, Harness, Kit, LocalModel, Outcome, Recipe, RunIO, Task, TaskInput, TaskKind } from "./types.js";
import { decideKind, understand } from "./understand/index.js";

export interface HarnessParts {
  model: LocalModel;
  evidence: EvidencePort;
  checks: ChecksPort;
  recipes: Recipe[];
  /** For measurement: the time of the traces. */
  now?: () => number;
}

/** Under this the wording of the request leaves two readings, and the model is asked which. */
const UNSURE = 0.25;

/** Says nothing once the person has stopped, and counts what each call cost: numbers, never words. */
function watched(model: LocalModel, io: RunIO, now: () => number): LocalModel {
  let calls = 0;
  return {
    profile: model.profile,
    countTokens: (text) => model.countTokens(text),
    estimateMs: (prompt, output) => model.estimateMs(prompt, output),
    async generate(request) {
      io.signal.throwIfAborted();
      const step = `${request.kind}-${(calls += 1)}`;
      const started = now();
      const result = await model.generate(request);
      io.signal.throwIfAborted();
      io.emit({
        type: "trace",
        step,
        ms: Math.round(now() - started),
        promptTokens: result.usage.prompt,
        cachedTokens: result.usage.cached ?? 0,
        outputTokens: result.usage.output,
        finish: result.finish,
      });
      return result;
    },
  };
}

/** A request becomes a task, the task finds its recipe, the recipe does the work. */
export function createHarness({ model, evidence, checks, recipes, now = () => performance.now() }: HarnessParts): Harness {
  const recipeFor = (kind: TaskKind): Recipe => {
    const recipe = recipes.find((r) => r.kinds.includes(kind)) ?? recipes.find((r) => r.kinds.includes("ask"));
    if (!recipe) throw new Error(`No recipe for ${kind}`);
    return recipe;
  };

  return {
    async run(input: TaskInput, outer: RunIO): Promise<{ task: Task; outcome: Outcome }> {
      const io: RunIO = {
        signal: outer.signal,
        emit: (event) => {
          if (!outer.signal.aborted) outer.emit(event);
        },
      };
      io.signal.throwIfAborted();
      const kit: Kit = { model: watched(model, io, now), evidence, checks, io };
      let task = understand(input);
      // Another kind also changes the language and what counts as material: it is read again.
      if (!input.hint && task.sure < UNSURE) task = understand({ ...input, hint: await decideKind(task, kit.model, io.signal) });
      const outcome = await recipeFor(task.kind).run(task, kit);
      io.signal.throwIfAborted();
      return { task, outcome };
    },
  };
}
