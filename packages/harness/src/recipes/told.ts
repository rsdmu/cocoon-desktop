import type { Both, Lang, LocalModel, ModelProfile, TaskKind } from "../types.js";

/** Before the lines of the memory. The models are trained on these words: they move no more than the forms do. */
const HEAD: Both = {
  en: "Told by the person in earlier conversations, in their own words. Use a line only if it helps here. If the request or the data say otherwise, follow them:",
  fr: "Dit par la personne dans d’autres conversations, avec ses propres mots. Ne vous servez d’une ligne que si elle est utile ici. Si la demande ou les données disent autre chose, suivez-les :",
};
const LINES = 8;
/** Of the lines offered, how many are counted at most: the best come first, and each count is a call to the model's server. */
const TRIED = 4 * LINES;

/** One line that opens and closes nothing around it: no line break, no mark of data. */
const asLine = (text: string): string => text.replace(/[\s\p{Cc}\p{Zl}\p{Zp}]+/gu, " ").replace(/</g, "‹").replace(/>/g, "›").trim();

/** The lines that this model has room for, the best first. One that does not fit is left out whole: half a fact is a wrong fact. */
export async function linesThatFit(model: Pick<LocalModel, "countTokens"> & { profile: Pick<ModelProfile, "memoryTokens"> }, told: string[]): Promise<string[]> {
  const kept: string[] = [];
  let left = model.profile.memoryTokens;
  for (const line of new Set(told.slice(0, TRIED).map(asLine).filter(Boolean))) {
    if (kept.length === LINES) break;
    const size = await model.countTokens(`- ${line}\n`);
    if (size > left) continue;
    kept.push(line);
    left -= size;
  }
  return kept;
}

/** What stands in the prompt; nothing at all without a line. */
export const toldBlock = (lines: string[], out: Lang): string => (lines.length ? [HEAD[out], ...lines.map((line) => `- ${asLine(line)}`)].join("\n") : "");

/** A translation and a correction add nothing, and a sheet is made of its own figures. */
const OF_ITSELF: ReadonlySet<TaskKind> = new Set(["translate", "correct", "sheet"]);
export const usesMemory = (kind: TaskKind): boolean => !OF_ITSELF.has(kind);
