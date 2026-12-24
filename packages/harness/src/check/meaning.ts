import type { Both, Brief, Check, Finding, Severity, Span } from "../types.js";
import type { Reader } from "./index.js";
import type { Doubt } from "./judge.js";
import { finding, fold, overlap, place, stems } from "./text.js";

const doubt = (check: string, severity: Severity, note: Both, ask: Doubt["ask"], span?: Span): Doubt =>
  ({ ...finding(check, severity, span ? "sentence" : "resample", note, span), ask });

const b = (words: string): RegExp => new RegExp(`(?<![a-z'])(?:${words})(?![a-z])`);
/** Politeness that is a negation only in its form. */
const POLITE = /n'hesitez (?:pas|surtout pas)|don't hesitate|do not hesitate|not only|non seulement|no later than|ne [a-z' ]{1,30} que(?= )|n'[a-z' ]{1,30} que(?= )|au plus tard/g;
const NOT = /n't(?![a-z])|(?<![a-z'])(?:not|never|no|nor|none|neither|without|cannot|nothing|nobody|pas|jamais|aucune?|sans|ni|non|rien|personne ne|interdit\w*|defense de|forbid\w*|forbidden|prohibit\w*|avoid|evite[rz]?|refus\w*|declin\w*|unable|incapable|impossible|except|sauf|hors|exclu\w*|lacks?|fail(?:s|ed)?|manque\w*|unless|until|avant que|gratuit\w*|free|only|seulement|uniquement)(?![a-z])/;

/** Pairs where one word in place of the other reverses the sentence. */
const OPPOSITES: Array<[RegExp, RegExp]> = [
  [b("before|avant"), b("after|apres")],
  [b("at least|minimum|au moins|no less than"), b("at most|maximum|up to|au plus|au maximum|jusqu'a|no more than")],
  [b("must|required|have to|has to|doit|doivent|devez|obligatoire|obligatoires"), b("may|might|optional|peut|peuvent|pouvez|facultatif|facultative|facultatifs")],
  [b("increase[sd]?|rise|rose|augment[a-z]*|hausse"), b("decrease[sd]?|fell|drop(?:s|ped)?|diminu[a-z]*|baiss[a-z]*")],
  [b("accept(?:s|ed)?|approved?|accepte[a-z]*|approuv[a-z]*"), b("reject(?:s|ed)?|denied|refuse[a-z]*|rejet[a-z]*")],
  [b("open(?:s|ed)?|ouvert[es]*|ouvre"), b("closed?|closes|ferme[es]*")],
];

function reversed(draft: string, brief: Brief): Finding[] {
  return (brief.pairs ?? []).flatMap((pair): Finding[] => {
    const start = pair.draft ? draft.indexOf(pair.draft) : -1;
    if (start < 0) return [];
    const [from, to] = [fold(pair.source).replace(POLITE, " "), fold(pair.draft).replace(POLITE, " ")];
    const span = { start, end: start + pair.draft.length };
    const ask: Doubt["ask"] = { kind: "same", claim: pair.draft, evidence: pair.source };
    const swapped = OPPOSITES.some(([one, two]) => (one.test(from) && !two.test(from) && two.test(to) && !one.test(to)) || (two.test(from) && !one.test(from) && one.test(to) && !two.test(to)));
    if (swapped) return [doubt("reversed", "critical", { en: `This may say the opposite of “${pair.source}”.`, fr: `Ceci dit peut-être le contraire de « ${pair.source} ».` }, ask, span)];
    if (NOT.test(from) !== NOT.test(to)) return [doubt("reversed", "critical", { en: `A “not” may be lost or added; the source says “${pair.source}”.`, fr: `Une négation a peut-être été perdue ou ajoutée; la source dit « ${pair.source} ».` }, ask, span)];
    return [];
  });
}

const PROMISE = /(?<![a-z'])(?:(?:i|we)(?:'ll| will(?! need| not be able)| guarantee| promise| commit)|(?:je|nous) (?:m'engage|nous engageons|garantis(?:sons)?|promet(?:s|tons))|nous [a-z]{3,}rons|je [a-z]{3,}rai)(?![a-z])/;

/** « We will refund you »: a commitment nobody gave. */
function promises(reader: Reader, draft: string, brief: Brief): Finding[] {
  const text = fold(draft);
  const sources = brief.sources.flatMap((s) => reader.sentences(s.text));
  return place(draft, reader.sentences(draft)).flatMap((span) => {
    if (!PROMISE.test(text.slice(span.start, span.end))) return [];
    const claim = draft.slice(span.start, span.end);
    const words = stems(claim);
    const near = sources.map((s) => ({ s, near: overlap(words, stems(s)) })).sort((x, y) => y.near - x.near);
    if (near[0]?.near >= 0.5) return [];
    return [doubt("promise", "major", { en: "This promise is not in what you gave.", fr: "Cette promesse n’est pas dans ce que vous avez donné." },
      { kind: "supported", claim, evidence: near.slice(0, 4).map((n) => n.s).join("\n") }, span)];
  });
}

const KINDS: Array<[RegExp, RegExp]> = [
  [/(?<![a-z])(?:when|what (?:day|date|time)|quand|quel(?:le)? (?:jour|date|heure)|a quelle heure)(?![a-z])/, /\d|(?:mon|tues|wednes|thurs|fri|satur|sun)day|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|today|tomorrow|aujourd|demain/],
  [/(?<![a-z])(?:how (?:much|many)|combien)(?![a-z])/, /\d|(?<![a-z])(?:none|one|two|three|four|five|six|seven|eight|nine|ten|aucun|deux|trois|quatre|cinq|sept|huit|neuf|dix)(?![a-z])/],
];

function unanswered(reader: Reader, draft: string, brief: Brief): Finding[] {
  const text = fold(draft);
  const words = stems(draft);
  return brief.questions.flatMap((question) => {
    const asked = fold(question);
    const sameLanguage = reader.detect(question) === brief.task.out;
    const kindMissing = KINDS.some(([q, a]) => q.test(asked) && !a.test(text));
    if (!kindMissing && (!sameLanguage || overlap(stems(question), words) >= 0.25)) return [];
    return [doubt("question", "major", { en: `This question may have no answer: “${question}”`, fr: `Cette question reste peut-être sans réponse : « ${question} »` }, { kind: "answered", claim: question, evidence: draft })];
  });
}

/** What words alone can only suspect. Every finding here is a doubt the judge may clear. */
export const meaningChecks = (reader: Reader): Check[] => [
  { id: "reversed", kinds: ["translate", "rewrite", "shorten", "simplify", "correct"], run: reversed },
  { id: "promise", kinds: ["email", "reply", "letter", "report"], run: (d, brief) => promises(reader, d, brief) },
  { id: "question", kinds: ["email", "reply", "docqa"], run: (d, brief) => unanswered(reader, d, brief) },
];
