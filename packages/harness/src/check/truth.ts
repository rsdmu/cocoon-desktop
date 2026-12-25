import type { Brief, Check, Fact, Finding, Lang, Span, TaskKind } from "../types.js";
import type { Reader } from "./index.js";
import { agrees, isExact, ledger, placed, spelled, type Placed } from "./match.js";
import { allSources, finding, fold, holding, overlap, place, stems } from "./text.js";
import { worked } from "./worked.js";

const CITED: TaskKind[] = ["docqa"];
const SIGN: Record<string, string> = { $: "$", CAD: "$", USD: "$", EUR: "€", GBP: "£" };
/** Spaces, quotes and case do not change a quotation. */
const bare = (text: string): string => fold(text).replace(/["«»“”]/g, "").replace(/\s+/g, " ").replace(/ ([:;?!%$,.])/g, "$1").trim();

/** The right amount under the wrong sign, or an English thousand in a French text: code can mend these alone. */
function mend(draft: Fact, facts: Fact[], lang: Lang): { fix: string; expected: string } | undefined {
  if (lang === "fr" && /^\d{1,3},\d{3}$/.test(draft.raw)) {
    const n = Number(draft.raw.replace(",", ""));
    if (facts.some((f) => f.value?.n === n)) return { fix: draft.raw.replace(",", "\u00a0"), expected: String(n) };
  }
  if (draft.kind !== "money") return undefined;
  const same = facts.filter((f) => f.kind === "money" && f.value?.n === draft.value?.n);
  const signs = new Set(same.map((f) => SIGN[f.value?.currency ?? ""]));
  const [sign] = signs;
  const number = /\d[\d.,\s]*\d|\d/.exec(draft.raw)?.[0];
  if (signs.size !== 1 || !sign || !number || !/^[\d.,\s$€£]+$/.test(draft.raw)) return undefined;
  return { fix: lang === "fr" ? `${number}\u00a0${sign}` : `${sign}${number}`, expected: same[0].raw };
}

/** The month stands somewhere without a year, and the year somewhere: « May 2024 » is no news. « May 2023 » does not give it. */
function apart(raw: string, brief: Brief): boolean {
  const [month, year] = fold(raw).split(/\s+/);
  const written = brief.sources.map((s) => s.text).join("\n");
  // « You may come », « a march »: no months.
  const text = fold(month === "may" || month === "march" ? written.replace(/\bma(?:y|rch)\b/g, "") : written);
  const alone = new RegExp(`(?<![a-z])${month}(?![a-z])(?!\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?(?:19|20)\\d\\d)`);
  return /^[a-z]+$/.test(month) && alone.test(text) && new RegExp(`(?<!\\d)${year}(?!\\d)`).test(text);
}

function newFacts(reader: Reader, draft: string, brief: Brief): Finding[] {
  const facts = ledger(reader, brief);
  const spans = place(draft, reader.sentences(draft));
  const all = placed(reader, draft, brief.task.out);
  return all.flatMap(({ fact, span }) => {
    const around = holding(spans, span) ?? span;
    // « 9 h » alone is an hour or a length: one reading that holds is enough.
    if (!fact.certain && all.some((other) => other.span.start === span.start && facts.some((f) => agrees(other.fact, f)))) return [];
    if (facts.some((f) => agrees(fact, f)) || worked(fact, facts, brief, draft.slice(around.start, around.end))) return [];
    // « May 2024 », said in one place as a month and in another as a year.
    if (/^date:\d{4}-\d\d$/.test(fact.key) && apart(fact.raw, brief)) return [];
    // « Trois points » may count what is written; a spelled number is not held against the draft.
    if (spelled(fact) && fact.kind === "number") return [];
    const code = mend(fact, facts, brief.task.out);
    if (code) return [finding("new-fact", "critical", "code", { en: `“${fact.raw}” should be ${code.expected}.`, fr: `« ${fact.raw} » devrait être ${code.expected}.` }, span, code.fix)];
    const near = facts.filter((f) => f.kind === fact.kind && (!fact.label || !f.label || overlap(stems(fact.label), stems(f.label)) > 0));
    const hint = near.length === 1 ? near[0].raw : undefined;
    return [finding("new-fact", "critical", "sentence", {
      en: `“${fact.raw}” is not in the sources.${hint ? ` They say “${hint}”.` : ""}`,
      fr: `« ${fact.raw} » n’est pas dans les sources.${hint ? ` Elles disent « ${hint} ».` : ""}`,
    }, span)];
  });
}

/** The sentence that speaks of the same thing: where a missing fact belongs. */
function home(reader: Reader, draft: string, about: string): Span | undefined {
  const words = stems(about);
  const ranked = place(draft, reader.sentences(draft))
    .map((span) => ({ span, near: overlap(words, stems(draft.slice(span.start, span.end))) }))
    .sort((a, b) => b.near - a.near);
  return ranked[0]?.near >= 0.2 ? ranked[0].span : undefined;
}

function lostFacts(reader: Reader, draft: string, brief: Brief): Finding[] {
  const have = placed(reader, draft, brief.task.out).map((p) => p.fact);
  const severity = brief.task.kind === "translate" || brief.task.kind === "correct" ? "critical" : "major";
  const found = new Map<string, Finding>();
  const lost = (fact: Fact, span: Span | undefined): void => {
    if (!found.has(fact.key)) found.set(fact.key, finding("lost-fact", severity, span ? "sentence" : "resample", { en: `“${fact.raw}” is missing.`, fr: `« ${fact.raw} » manque.` }, span));
  };
  for (const pair of brief.pairs ?? []) {
    const start = pair.draft ? draft.indexOf(pair.draft) : -1;
    if (start < 0) continue;
    const said = reader.facts(pair.draft, brief.task.out, "source");
    for (const fact of reader.facts(pair.source, reader.detect(pair.source), "source").filter((f) => isExact(f) && f.certain && !spelled(f)))
      if (!said.some((f) => agrees(f, fact) || agrees(fact, f))) lost(fact, { start, end: start + pair.draft.length });
  }
  const written = bare(draft);
  for (const key of new Set(brief.required)) {
    const fact = brief.facts.find((f) => f.key === key);
    if (!fact || have.some((f) => agrees(f, fact) || agrees(fact, f)) || written.includes(bare(fact.raw))) continue;
    // A name or a decision has no exact key in the other language.
    if (!isExact(fact) && (fact.kind !== "name" || brief.task.kind === "translate")) continue;
    lost(fact, home(reader, draft, fact.sentence));
  }
  return [...found.values()];
}

function keptWords(reader: Reader, draft: string, brief: Brief): Finding[] {
  const written = bare(draft);
  return brief.task.keep.filter((word) => word.trim() && !written.includes(bare(word))).map((word) => {
    const span = home(reader, draft, brief.sources.flatMap((s) => reader.sentences(s.text)).find((s) => bare(s).includes(bare(word))) ?? word);
    return finding("keep", "major", span ? "sentence" : "resample", { en: `“${word}” must stay as it is.`, fr: `« ${word} » doit rester tel quel.` }, span);
  });
}

function newNames(reader: Reader, draft: string, brief: Brief): Finding[] {
  const known = stems(allSources(brief));
  const names = reader.facts(draft, brief.task.out, "source").filter((f) => f.kind === "name");
  return [...new Map(names.map((f) => [f.key, f])).values()].flatMap((fact) => {
    const words = stems(fact.raw);
    const start = draft.indexOf(fact.raw);
    if (!words.size || start < 0 || overlap(words, known) > 0) return [];
    return [finding("new-name", "major", "sentence", { en: `“${fact.raw}” is not named in the sources.`, fr: `« ${fact.raw} » n’est pas nommé dans les sources.` }, { start, end: start + fact.raw.length })];
  });
}

/** Straight marks go two by two, short words in quotes included: what stands between two quotations is not one. */
const QUOTED = /«\s*([^«»\n]+?)\s*»|“\s*([^“”\n]+?)\s*”|"\s*([^"\n]+?)\s*"/g;

function quotes(reader: Reader, draft: string, brief: Brief): Finding[] {
  const sources = brief.sources.map((s) => ({ ...s, text: bare(s.text), lang: reader.detect(s.text) }));
  return [...draft.matchAll(QUOTED)].flatMap((m): Finding[] => {
    const words = m[1] ?? m[2] ?? m[3];
    const quote = bare(words).replace(/[.,;…]+$/, "");
    if (words.length < 12 || quote.split(" ").length < 4) return [];
    const span = { start: m.index, end: m.index + m[0].length };
    const after = /^[^.\n[]{0,20}\[(\d+)\]/.exec(draft.slice(span.end));
    const where = sources.filter((s) => quote.split(/\s*(?:…|\.{3}|\[\.{3}\])\s*/).every((part) => s.text.includes(part)));
    if (!where.length) {
      // A quotation put into the other language cannot be found word for word.
      if (!sources.some((s) => s.lang === reader.detect(words))) return [];
      return [finding("quote", "critical", "sentence", { en: "This quotation is not in the sources word for word.", fr: "Cette citation n’est pas mot pour mot dans les sources." }, span)];
    }
    if (!after || where.some((s) => s.n === Number(after[1])) || where[0].n < 1) return [];
    const start = span.end + after[0].lastIndexOf("[");
    return [finding("citation", "critical", "code", { en: `This quotation comes from [${where[0].n}].`, fr: `Cette citation vient de [${where[0].n}].` }, { start, end: span.end + after[0].length }, `[${where[0].n}]`)];
  });
}

/** The one passage that holds every fact of the sentence, if there is just one. */
function onlyHolder(reader: Reader, facts: Placed[], brief: Brief): number | undefined {
  if (!facts.length) return undefined;
  const holders = brief.sources.filter((s) => {
    const own = reader.facts(s.text, reader.detect(s.text), "source");
    return s.n > 0 && facts.every(({ fact }) => own.some((f) => agrees(fact, f)));
  });
  return holders.length === 1 ? holders[0].n : undefined;
}

function citations(reader: Reader, draft: string, brief: Brief): Finding[] {
  const known = new Set(brief.sources.map((s) => s.n).filter((n) => n > 0));
  if (!known.size) return [];
  const facts = placed(reader, draft, brief.task.out);
  const cited = /\[\d+\]/.test(draft);
  const found = place(draft, reader.sentences(draft)).flatMap((span): Finding[] => {
    const text = draft.slice(span.start, span.end);
    const marks = [...text.matchAll(/\[(\d+)\]/g)];
    const holder = onlyHolder(reader, facts.filter((p) => holding([span], p.span)), brief);
    const wrong = marks.filter((m) => !known.has(Number(m[1])));
    if (wrong.length) return wrong.map((m) => {
      const at = span.start + m.index;
      const fix = holder && !marks.some((o) => Number(o[1]) === holder) ? `[${holder}]` : "";
      return finding("citation", "critical", "code", { en: `There is no source ${m[0]}.`, fr: `Il n’y a pas de source ${m[0]}.` }, { start: at, end: at + m[0].length }, fix);
    });
    if (!holder || marks.some((m) => Number(m[1]) === holder)) return [];
    if (marks.length === 1) {
      const at = span.start + marks[0].index;
      return [finding("citation", "critical", "code", { en: `These figures come from [${holder}].`, fr: `Ces chiffres viennent de [${holder}].` }, { start: at, end: at + marks[0][0].length }, `[${holder}]`)];
    }
    if (marks.length) return [];
    // The number goes before the full stop.
    const end = span.start + text.replace(/[.!?…\s]+$/, "").length;
    return [finding("citation", "major", "code", { en: "The source was not given.", fr: "La source n’était pas indiquée." }, { start: end, end }, ` [${holder}]`)];
  });
  if (!cited && !found.length) {
    const spans = place(draft, reader.sentences(draft));
    const best = brief.sources.filter((s) => s.n > 0).map((s) => ({ n: s.n, near: overlap(stems(draft), stems(s.text)) })).sort((a, b) => b.near - a.near);
    const last = spans.at(-1);
    if (last && best[0].near >= 0.5 && best[0].near > (best[1]?.near ?? 0) + 0.15) {
      const end = last.start + draft.slice(last.start, last.end).replace(/[.!?…\s]+$/, "").length;
      return [finding("citation", "major", "code", { en: "The source was not given.", fr: "La source n’était pas indiquée." }, { start: end, end }, ` [${best[0].n}]`)];
    }
  }
  return found;
}

/** Nothing new, nothing lost, every quotation and every number of a source right. */
export const truthChecks = (reader: Reader): Check[] => [
  { id: "new-fact", kinds: "all", run: (d, b) => newFacts(reader, d, b) },
  { id: "lost-fact", kinds: "all", run: (d, b) => lostFacts(reader, d, b) },
  { id: "keep", kinds: "all", run: (d, b) => keptWords(reader, d, b) },
  { id: "new-name", kinds: ["email", "reply", "summary", "docqa", "letter", "report"], run: (d, b) => newNames(reader, d, b) },
  { id: "quote", kinds: ["docqa", "summary", "report"], run: (d, b) => quotes(reader, d, b) },
  { id: "citation", kinds: CITED, run: (d, b) => citations(reader, d, b) },
];
