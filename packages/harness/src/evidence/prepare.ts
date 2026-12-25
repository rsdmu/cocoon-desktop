import type { Both, Embedder, Evidence, EvidencePort, Fact, Lang, Omission, Passage, Place, SourceDoc, TaskKind } from "../types.js";
import { compute } from "./compute.js";
import { facts } from "./facts.js";
import { asRead } from "./orders.js";
import { prose } from "./prose.js";
import { rank, type Entry } from "./rank.js";
import { readSource } from "./source.js";
import { terms } from "./terms.js";
import { detect, fold, tokens } from "./text.js";

/** Sources in, one short numbered brief out; what did not fit is said. */

const SEARCHES: ReadonlySet<TaskKind> = new Set(["docqa", "ask", "sheet"]);
const WEIGHT: Partial<Record<Fact["kind"], number>> = { decision: 3, deadline: 3, owner: 2, money: 2, request: 2, date: 1, percent: 1 };

/** Data can never close its own fence, whatever is written in it. */
function fence(name: string, body: string): string {
  const safe = body.replace(/<(\s*\/?\s*untrusted)/gi, "‹$1");
  return `<untrusted_data name="${name.replace(/["<>\n\r]/g, " ").slice(0, 120)}">\n${safe}\n</untrusted_data>`;
}

function written(docs: SourceDoc[], kept: Passage[], out: Lang): string {
  return docs.flatMap((doc) => {
    let heading: string | undefined;
    const lines = kept.flatMap((p, i) => {
      if (p.doc !== doc.id) return [];
      const title = p.heading && p.heading !== heading ? [`— ${p.heading}`] : [];
      heading = p.heading;
      return [...title, `[${i + 1}] ${asRead(p.text, out)}`];
    });
    return lines.length ? [fence(doc.name, lines.join("\n"))] : [];
  }).join("\n\n");
}

const samePlace = (a: Place, b: Place): boolean => JSON.stringify(a) === JSON.stringify(b);

/** « However », « celle-ci »: the sentence before is needed to understand it, and exceptions live there. */
const LEANS = /^(?:however|but|except|unless|this|these|it|they|otherwise|toutefois|cependant|mais|sauf|celle-ci|celui-ci|ceux-ci|celles-ci|cela|il|elle|ils|elles|sinon)\b/;

function choose(entries: Entry[], scores: number[], must: ReadonlySet<number>, budget: number): Set<number> {
  const cost = entries.map((e) => tokens(e.passage.text) + tokens(e.passage.heading ?? "") / 4 + 5);
  if (cost.reduce((a, c) => a + c, 0) <= budget) return new Set(entries.keys());
  const kept = new Set<number>();
  let left = budget;
  const take = (i: number): void => { if (!kept.has(i) && cost[i]! <= left) { left -= cost[i]!; kept.add(i); } };
  const order = [...entries.keys()].sort((a, c) => Number(must.has(c)) - Number(must.has(a)) || scores[c]! - scores[a]! || a - c);
  for (const i of order) {
    take(i);
    if (!kept.has(i)) continue;
    const near = (at: number): boolean => entries[at]?.passage.doc === entries[i]!.passage.doc;
    if (near(i - 1) && LEANS.test(fold(entries[i]!.passage.text))) take(i - 1);
    if (scores[i]! > 0 && near(i + 1) && LEANS.test(fold(entries[i + 1]!.passage.text))) take(i + 1);
  }
  return kept;
}

const where = (place: Place): Both => {
  switch (place.kind) {
    case "page": return { en: `page ${place.page}`, fr: `page ${place.page}` };
    case "slide": return { en: `slide ${place.slide}`, fr: `diapositive ${place.slide}` };
    case "mail": return { en: `message ${place.turn}`, fr: `message ${place.turn}` };
    case "paragraph": return { en: `paragraph ${place.n}`, fr: `paragraphe ${place.n}` };
    default: return { en: "some rows", fr: "des lignes" };
  }
};

function omissions(docs: SourceDoc[], entries: Entry[], kept: ReadonlySet<number>): Omission[] {
  return docs.flatMap((doc): Omission[] => {
    if (!doc.passages.length) return [{ doc: doc.id, say: { en: `No text could be read in “${doc.name}”.`, fr: `Aucun texte n’a pu être lu dans «\u00a0${doc.name}\u00a0».` } }];
    const left = entries.flatMap((e, i) => (e.passage.doc === doc.id && !kept.has(i) ? [where(e.passage.place)] : []));
    if (!left.length) return [];
    const places = (lang: "en" | "fr"): string => { const all = [...new Set(left.map((p) => p[lang]))]; return all.length > 4 ? `${all.slice(0, 4).join(", ")}…` : all.join(", "); };
    return [{ doc: doc.id, say: { en: `Part of “${doc.name}” was not used: ${places("en")}.`, fr: `Une partie de «\u00a0${doc.name}\u00a0» n’a pas été utilisée\u00a0: ${places("fr")}.` } }];
  });
}

/** Asked who, when or how much, and the text holds a name, a date or an amount: it may answer in other words. */
function mayAnswer(question: string, found: Fact[]): boolean {
  const plain = fold(question);
  const has = (...kinds: Array<Fact["kind"]>): boolean => found.some((f) => kinds.includes(f.kind));
  return (/\b(?:who|qui|whom)\b/.test(plain) && has("name", "owner"))
    || (/\b(?:when|quand|what time|quelle heure|quelle date)\b/.test(plain) && has("date", "time"))
    || (/\b(?:how much|how many|how long|combien)\b/.test(plain) && has("number", "money", "quantity", "percent"))
    || (/\b(?:where|ou)\b/.test(plain) && has("address"));
}
/** « What is it about », « résume ce fichier »: a question on the whole, not on a word of it. */
const ABOUT_ALL = /\b(?:about|summar\w*|main|overview|key points|document|file|resum\w*|de quoi|sujet|essentiel|principa\w*|fichier|points)\b/;

export async function prepare({ question, task, budget }: Parameters<EvidencePort["prepare"]>[0], embedder?: Embedder): Promise<Evidence> {
  const docs = task.input.sources.map(readSource);
  const ledger = new Map<string, Fact[]>();
  const entries = docs.flatMap((doc) => doc.passages.map((passage): Entry => {
    const found = facts(passage.text, doc.lang, "source").map((f) => ({ ...f, id: `${passage.id}.${f.id}`, passage: passage.id }));
    ledger.set(passage.id, found);
    return { passage, lang: doc.lang, keys: [...new Set(found.filter((f) => f.certain).map((f) => f.key))] };
  }));
  const asked = detect(question);
  const keys = [...new Set(facts(question, asked, "request").filter((f) => f.certain).map((f) => f.key))];
  const { scores, found } = await rank(question, keys, entries, embedder);
  const searches = SEARCHES.has(task.kind);
  // A summary or a reply wants what matters, not what looks like the request.
  if (!searches) entries.forEach((e, i) => (scores[i]! += ledger.get(e.passage.id)!.reduce((n, f) => n + (WEIGHT[f.kind] ?? 0), 0)));

  const tables = compute(question, docs);
  const computed = tables.length ? tables : prose(question, entries.map((e) => e.passage), ledger);
  const used = computed.flatMap((c) => c.places);
  const firsts = new Set(docs.map((d) => d.passages[0]?.id));
  const rowOf = (p: Passage): boolean => docs.some((d) => d.id === p.doc && d.tables.some((t) => t.rows.some((row) => samePlace(row[0]!.place, p.place) && row.some((c) => used.some((u) => samePlace(u, c.place)))))) || used.some((u) => samePlace(u, p.place));
  const must = new Set(entries.flatMap((e, i) => (firsts.has(e.passage.id) || (used.length > 0 && rowOf(e.passage)) ? [i] : [])));
  const results = computed.map((c) => `- ${c.text[task.out]}`);
  const head = task.out === "fr" ? "Résultats calculés, à reprendre exactement\u00a0:" : "Computed results, to be copied exactly:";
  const block = results.length ? fence(task.out === "fr" ? "calculs" : "results", `${head}\n${results.join("\n")}`) : "";
  const kept = choose(entries, scores, must, budget - tokens(block));
  const passages = entries.filter((_, i) => kept.has(i)).map((e) => e.passage);

  const text = [...passages.map((p) => p.text), ...(task.input.target?.blocks.map((b) => b.text) ?? [])].join("\n");
  const from = text.trim() ? detect(text) : asked;
  const omitted = omissions(docs, entries, kept);
  const sameLanguage = docs.every((d) => d.lang === asked);
  // Only a text too long to be read whole is judged by its words; else the model reads it and says so itself.
  const nothing = searches && omitted.length > 0 && !computed.length && found === 0 && sameLanguage && !embedder && !ABOUT_ALL.test(fold(question)) && !mayAnswer(question, [...ledger.values()].flat());
  return {
    prompt: [written(docs, passages, task.out), block].filter(Boolean).join("\n\n"),
    passages,
    facts: passages.flatMap((p) => ledger.get(p.id) ?? []),
    computed,
    terms: terms(text || question, from, task.out, task.input.terms ?? []),
    omitted,
    coverage: !entries.length || nothing ? "none" : omitted.length || (searches && found < 0.5) ? "partial" : "full",
  };
}
