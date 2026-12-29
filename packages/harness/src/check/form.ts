import type { Brief, Check, Finding, Span, TaskKind } from "../types.js";
import type { Reader } from "./index.js";
import { textStarts } from "../evidence/text.js";
import { allSources, finding, fold, place, wordCount } from "./text.js";

const WRITING: TaskKind[] = ["rewrite", "shorten", "simplify", "correct", "email", "reply", "summary", "translate", "letter", "report"];

function broken(reader: Reader, draft: string): Finding[] {
  if (!/[\p{L}\p{N}]/u.test(draft)) return [finding("broken", "critical", "resample", { en: "Nothing was written.", fr: "Rien n’a été écrit." })];
  const found: Finding[] = [];
  const seen = new Map<string, number>();
  // Three messages may each say when the order comes.
  const starts = textStarts(draft);
  for (const span of place(draft, reader.sentences(draft))) {
    const text = starts.filter((start) => start <= span.start).length;
    const key = fold(draft.slice(span.start, span.end)).replace(/[^a-z0-9]+/g, " ").trim();
    if (key.split(" ").length < 5) continue;
    const said = `${text} ${key}`;
    seen.set(said, (seen.get(said) ?? 0) + 1);
    if (seen.get(said)! > 1) found.push(finding("broken", "major", "code", { en: "A sentence was repeated.", fr: "Une phrase était répétée." }, span, ""));
  }
  const end = fold(draft.trimEnd().split("\n").at(-1)!);
  if (/(?:[,(«]|\b(?:and|or|the|of|to|a|with|for|et|ou|le|la|les|de|du|des|un|une|avec|pour|que))$/.test(end) && !/[,]$/.test(end) || (/,$/.test(end) && end.split(" ").length > 6))
    found.push(finding("broken", "critical", "resample", { en: "The text stops in the middle of a sentence.", fr: "Le texte s’arrête au milieu d’une phrase." }));
  return found;
}

const DOES: Array<{ done: string; claims: RegExp; known: RegExp }> = [
  { done: "attached", known: /\battach|\benclos|\bci-joint|\bpieces? jointe|\ben annexe|\bjoin(?:s|dre|t)\b/,
    claims: /\b(?:i|we)(?:'ve| have)? (?:just |also )?(?:attached|enclosed)\b|\b(?:see|find|is|are) (?:the )?(?:attached|enclosed)\b|\battached (?:is|are|you)\b|\bci-joint(?:e|s|es)?\b|\ben piece jointe\b|\bj'ai joint\b|\bvous trouverez (?:joint|en annexe)/g },
  { done: "sent", known: /\bsend|\bsent\b|\bemailed|\bforward|\benvoy|\benvoi|\btransmis|\btransmet/,
    claims: /\b(?:i|we)(?:'ve| have)? (?:just |already )?(?:sent|emailed|forwarded)\b|\b(?:j'ai|nous avons|je vous ai|nous vous avons) (?:deja |bien )?(?:envoye|transmis|expedie)/g },
  { done: "booked", known: /\bbook|\bschedul|\breserv|\bplanifi|\bfixe/,
    claims: /\b(?:i|we)(?:'ve| have)? (?:just |already )?(?:booked|scheduled|reserved)\b|\b(?:j'ai|nous avons) (?:deja |bien )?(?:reserve|planifie|fixe)/g },
  { done: "saved", known: /\bsav(?:e|ing)|\bupload|\bupdat|\benregistr|\btelevers|\bmis a jour|\bmettre a jour/,
    claims: /\b(?:i|we)(?:'ve| have) (?:just |already )?(?:saved|uploaded|updated)\b|\b(?:j'ai|nous avons) (?:deja |bien )?(?:enregistre|televerse|mis a jour)/g },
];

/** « I have attached », when nothing was attached and nobody said so. */
function claims(draft: string, brief: Brief): Finding[] {
  const sources = fold(allSources(brief));
  return DOES.filter((d) => !brief.done.includes(d.done) && !d.known.test(sources)).flatMap((d) =>
    [...fold(draft).matchAll(d.claims)].map((m) => {
      const said = draft.slice(m.index, m.index + m[0].length);
      return finding("action", "critical", "sentence", { en: `“${said}” claims something that was not done.`, fr: `« ${said} » affirme une chose qui n’a pas été faite.` }, { start: m.index, end: m.index + m[0].length });
    }));
}

const inQuotes = (draft: string, span: Span): boolean => /[«“"]/.test(draft.slice(span.start, span.end)) || (draft.lastIndexOf("«", span.start) > draft.lastIndexOf("»", span.start));

function language(reader: Reader, draft: string, brief: Brief): Finding[] {
  const out = brief.task.out;
  const long = place(draft, reader.sentences(draft)).filter((s) => wordCount(draft.slice(s.start, s.end)) >= 7 && !inQuotes(draft, s));
  const wrong = long.filter((s) => reader.detect(draft.slice(s.start, s.end)) !== out);
  const note = { en: `This must be in ${out === "fr" ? "French" : "English"}.`, fr: `Ce texte doit être en ${out === "fr" ? "français" : "anglais"}.` };
  if (wrong.length > 1 && wrong.length > long.length / 3 || (wordCount(draft) >= 7 && wrong.length > 0 && reader.detect(draft) !== out)) return [finding("language", "critical", "resample", note)];
  return wrong.map((s) => finding("language", "major", "sentence", note, s));
}

function informal(draft: string, brief: Brief): Finding[] {
  if (brief.task.out !== "fr" || brief.task.address !== "vous") return [];
  const m = /(?<![\w-])(?:tu|toi|tes|t'(?=[aeiouyh]))(?![\w-]|')|(?<![\w-])t'(?=[aeiouyh])/.exec(fold(draft));
  return m ? [finding("address", "major", "sentence", { en: "Use “vous” here.", fr: "Employez « vous » ici." }, { start: m.index, end: m.index + m[0].length })] : [];
}

const NAMES = { words: ["words", "mots"], sentences: ["sentences", "phrases"], bullets: ["points", "points"], paragraphs: ["paragraphs", "paragraphes"] } as const;

function measure(reader: Reader, draft: string, of: keyof typeof NAMES): number {
  const lines = draft.split("\n").filter((l) => l.trim());
  if (of === "words") return wordCount(draft);
  if (of === "bullets") return lines.filter((l) => /^\s*(?:[-*•–]|\d+[.)])\s/.test(l)).length;
  if (of === "paragraphs") return draft.split(/\n\s*\n/).filter((p) => p.trim() && !/^#/.test(p.trim())).length;
  return reader.sentences(draft).filter((s) => /\p{L}/u.test(s) && !/^#/.test(s)).length;
}

function lengths(reader: Reader, draft: string, brief: Brief): Finding[] {
  return brief.task.limits.flatMap((limit) => {
    if (limit.of === "subject") return [];
    const n = measure(reader, draft, limit.of);
    const [en, fr] = NAMES[limit.of];
    if (limit.max !== undefined && n > limit.max) return [finding("length", "major", "resample", { en: `Length aimed for: at most ${limit.max} ${en}. This text has ${n}.`, fr: `Longueur visée : ${limit.max} ${fr} au plus. Ce texte en a ${n}.` })];
    if (limit.min !== undefined && n < limit.min) return [finding("length", "major", "resample", { en: `Length aimed for: at least ${limit.min} ${en}. This text has ${n}.`, fr: `Longueur visée : ${limit.min} ${fr} au moins. Ce texte en a ${n}.` })];
    return [];
  });
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The word in its usual forms: « refroidir » also finds « refroidissez », « remorqueur » never « remorque ». */
const forms = (word: string): RegExp => {
  const w = fold(word).trim();
  const verb = /^[a-z]{4,}(?:ir|er|re)$/.test(w) ? `${escape(w.slice(0, -2))}[a-z]{0,7}` : `${w.split(/\s+/).map((p) => `${escape(p)}(?:e?s|x|e)?`).join("\\s+")}`;
  return new RegExp(`(?<![a-z0-9])${verb}(?![a-z0-9])`, "g");
};

const INFINITIVE = /^[a-z]{3,}(?:er|ir|re)$/;
function glossary(draft: string, brief: Brief): Finding[] {
  const text = fold(draft);
  return brief.terms.flatMap((term) => {
    const note = { en: `Say “${term.use}” for “${term.source}”.`, fr: `Dites « ${term.use} » pour « ${term.source} ».` };
    const bad = term.avoid.flatMap((word) => [...text.matchAll(forms(word))].map((m) => {
      const span = { start: m.index, end: m.index + m[0].length };
      // One infinitive for another changes nothing around it; a noun may change its article, so the model does that.
      const alone = m[0] === fold(word) && brief.task.out === "fr" && INFINITIVE.test(m[0]) && INFINITIVE.test(fold(term.use));
      if (!alone) return finding("term", "critical", "sentence", note, span);
      const capital = /\p{Lu}/u.test(draft[span.start]);
      return finding("term", "critical", "code", note, span, capital ? term.use[0].toUpperCase() + term.use.slice(1) : term.use);
    }));
    if (bad.length || forms(term.use).test(text) || brief.task.kind !== "translate") return bad;
    const pair = brief.pairs?.find((p) => forms(term.source).test(fold(p.source)));
    const start = pair?.draft ? draft.indexOf(pair.draft) : -1;
    // Without the sentence it belongs to, a synonym may be right: noted, not forced.
    return start < 0 ? [finding("term", "minor", "tell", note)] : [finding("term", "major", "sentence", note, { start, end: start + pair!.draft.length })];
  });
}

/** What can be judged without knowing whether it is true. */
export const formChecks = (reader: Reader): Check[] => [
  { id: "broken", kinds: "all", run: (d) => broken(reader, d) },
  { id: "language", kinds: "all", run: (d, b) => language(reader, d, b) },
  { id: "action", kinds: [...WRITING, "docqa", "ask"], run: claims },
  { id: "address", kinds: WRITING, run: informal },
  { id: "length", kinds: "all", run: (d, b) => lengths(reader, d, b) },
  { id: "term", kinds: "all", run: glossary },
];
