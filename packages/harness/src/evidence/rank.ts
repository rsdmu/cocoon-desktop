import type { Embedder, Lang, Passage } from "../types.js";
import { synonyms } from "./lexicon.js";
import { contentWords, stem } from "./text.js";

/** BM25 with the words, their other names in both languages, and amounts and dates by value. */

export interface Entry { passage: Passage; lang: Lang; keys: string[] }
export interface Ranking { scores: number[]; /** Share of the question's words found somewhere, under any name. */ found: number }

export async function rank(question: string, questionKeys: string[], entries: Entry[], embedder?: Embedder): Promise<Ranking> {
  const asked = [...new Set(contentWords(question))].filter((w) => !/^\d+$/.test(w) || !questionKeys.length);
  const docs = entries.map((e) => {
    const count = new Map<string, number>();
    const add = (term: string, weight: number): void => void count.set(term, (count.get(term) ?? 0) + weight);
    const body = contentWords(e.passage.text).map((w) => stem(w, e.lang));
    body.forEach((s) => add(s, 1));
    contentWords(e.passage.heading ?? "").forEach((w) => add(stem(w, e.lang), 1.5));
    e.keys.forEach((k) => add(k, 2));
    return { count, length: body.length };
  });
  const mean = docs.reduce((n, d) => n + d.length, 0) / Math.max(1, docs.length) || 1;
  const scores = docs.map(() => 0);
  const score = (termOf: (lang: Lang) => string, weight: number): boolean => {
    const tf = docs.map((d, i) => d.count.get(termOf(entries[i]!.lang)) ?? 0);
    const df = tf.filter(Boolean).length;
    const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
    tf.forEach((t, i) => { if (t) scores[i]! += (weight * idf * t * 2.2) / (t + 1.2 * (0.25 + (0.75 * docs[i]!.length) / mean)); });
    return df > 0;
  };
  let found = 0;
  for (const word of asked) {
    let hit = score((lang) => stem(word, lang), 1);
    const names = { en: synonyms(word, "en"), fr: synonyms(word, "fr") };
    for (let i = 0; i < Math.max(names.en.length, names.fr.length); i += 1) hit = score((lang) => names[lang][i] ?? "\u0000", 0.4) || hit;
    if (hit) found += 1;
  }
  for (const key of questionKeys) if (score(() => key, 2)) found += 1;
  const total = asked.length + questionKeys.length;
  if (embedder && entries.length) await blend(question, entries, scores, embedder);
  return { scores, found: total ? found / total : 1 };
}

/** Two orders made one by their places, so that no scale has to be tuned. */
async function blend(question: string, entries: Entry[], scores: number[], embedder: Embedder): Promise<void> {
  const [asked, ...vectors] = await embedder.embed([question, ...entries.map((e) => e.passage.text)]);
  const near = vectors.map((v) => {
    let dot = 0; let a = 0; let b = 0;
    v.forEach((x, i) => { const y = asked![i] ?? 0; dot += x * y; a += x * x; b += y * y; });
    return dot / (Math.sqrt(a * b) || 1);
  });
  const places = (list: number[]): number[] => { const order = list.map((_, i) => i).sort((x, y) => list[y]! - list[x]!); const out: number[] = []; order.forEach((i, at) => (out[i] = at)); return out; };
  const [byWords, bySense] = [places(scores), places(near)];
  scores.forEach((s, i) => (scores[i] = (s > 0 ? 1 / (60 + byWords[i]!) : 0) + 1 / (60 + bySense[i]!)));
}
