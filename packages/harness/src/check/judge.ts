import type { Finding, LocalModel, Shape } from "../types.js";

/** A finding made on a habit of language: the model is asked before anything is changed. */
export interface Doubt extends Finding { ask: { kind: "same" | "supported" | "answered"; claim: string; evidence: string } }
export const isDoubt = (finding: Finding): finding is Doubt => "ask" in finding;

/** One plain question each. Asked both ways, the 3B model answered the same word twice and cancelled itself out. */
const QUESTIONS: Record<Doubt["ask"]["kind"], (evidence: string, claim: string) => string> = {
  same: (evidence, claim) => `Text 1: "${evidence}"\nText 2: "${claim}"\n\nDo these two texts mean the same thing?`,
  supported: (evidence, claim) => `Text: "${evidence}"\n\nIs this stated in the text: "${claim}"?`,
  answered: (evidence, claim) => `Text: "${evidence}"\n\nDoes the text deal with this question, even to say that the answer is not known: "${claim}"?`,
};

/** 0 to 1: how much the model leans to the first of two words, asked for one of them. */
export async function leaning(model: LocalModel, question: string, words: readonly [string, string], signal: AbortSignal): Promise<number> {
  const shape: Shape<string> = { grammar: `root ::= "${words[0]}" | "${words[1]}"`, maxTokens: 2, parse: (text) => words.find((word) => text.trim().toLowerCase().startsWith(word)) };
  const result = await model.generate({ messages: [{ role: "user", content: question }], kind: "choose", maxTokens: 2, shape, sampling: { temperature: 0 }, think: false, topProbs: 10, signal });
  const weight = [0, 0];
  for (const { token, p } of result.probs?.[0]?.top ?? []) {
    const word = words.indexOf(token.trim().toLowerCase());
    if (word >= 0) weight[word]! += p;
  }
  const [first, second] = weight as [number, number];
  if (first + second > 0) return first / (first + second);
  const said = shape.parse(result.text);
  return said === undefined ? 0.5 : said === words[0] ? 0.8 : 0.2;
}

/** 0 to 1: how sure the model is that the doubt is unfounded. */
export const cleared = (model: LocalModel, { kind, claim, evidence }: Doubt["ask"], signal: AbortSignal): Promise<number> =>
  leaning(model, `${QUESTIONS[kind](evidence, claim)} Answer yes or no.`, ["yes", "no"], signal);
