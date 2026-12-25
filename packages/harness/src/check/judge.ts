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

const YES_NO: Shape<boolean> = {
  grammar: 'root ::= "yes" | "no"',
  maxTokens: 2,
  parse: (text) => (/^\s*yes/i.test(text) ? true : /^\s*no/i.test(text) ? false : undefined),
};

/** 0 to 1: how sure the model is of « yes » to one plain question. */
export async function sureOf(model: LocalModel, question: string, signal: AbortSignal): Promise<number> {
  const result = await model.generate({ messages: [{ role: "user", content: `${question} Answer yes or no.` }], kind: "choose", maxTokens: 2, shape: YES_NO, sampling: { temperature: 0 }, think: false, topProbs: 10, signal });
  let [forYes, forNo] = [0, 0];
  for (const { token, p } of result.probs?.[0]?.top ?? []) {
    const word = token.trim().toLowerCase();
    if (word === "yes") forYes += p;
    else if (word === "no") forNo += p;
  }
  if (forYes + forNo > 0) return forYes / (forYes + forNo);
  const said = YES_NO.parse(result.text);
  return said === undefined ? 0.5 : said ? 0.8 : 0.2;
}

/** 0 to 1: how sure the model is that the doubt is unfounded. */
export const cleared = (model: LocalModel, { kind, claim, evidence }: Doubt["ask"], signal: AbortSignal): Promise<number> =>
  sureOf(model, QUESTIONS[kind](evidence, claim), signal);
