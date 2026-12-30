import type { TaskInput, TaskKind } from "../types.js";
import { countWords, ORDER, plain } from "./words.js";
import { sentencesOf } from "./demands.js";
import { writesToSomeone } from "./someone.js";

const QUESTION = /^(?:what|who|whom|whose|when|where|why|how|which|is|are|was|were|do|does|did|has|have|should|according|qui|que (?:dit|disent|donne\w*|faut|peut|se passe|veut)|qu'est-ce|quoi|quand|ou|pourquoi|comment|combien|quel\w*|est-ce|est-il|y a-t-il|a quoi|a quelle|find|cherche\w*|trouve\w*)\b/;

/** « In French, which… » and « Les emplois ont-ils augmenté? » ask as much as « Which… ». */
const isQuestion = (sentence: string): boolean => {
  const text = plain(sentence).replace(/^(?:in|en) (?:english|french|anglais|francais),? /, "");
  return QUESTION.test(text) || (/\?["»”]?$/.test(text) && /\w-(?:t-)?(?:il|elle|ils|elles|on)\b/.test(text));
};

const ON_REPLYING = new RegExp(
  `^(?:[«“"][^»”"]+[»”"],? )?(?:${[
    "on (?:repond|dit|ecrit) (?:quoi|comment|quand)\\b", "est-ce que? ?(?:ca|cela)\\b", "c'est (?:[a-z]+ ){1,3}\\?",
    "(?:is|are|was|were|does|did|why|when|who|whom|should|must|am i|which)\\b", "how (?:soon|long|quickly|fast|late|often|many|much|formal\\w*)\\b", "do (?:i|we|you|people|they)\\b", "can (?:i|we|one|people|someone)\\b", "how (?:do|does|did|can) (?:you|people|one|we|i) (?:usually |normally |best )?(?:(?:reply|respond|answer) (?:to )?(?:an? |«|all\\b)|(?:set|turn|switch|schedule|stop|disable|cancel|unsend|undo|make|program|automate)\\b)", "what (?:does|do|happens|if)\\b",
    "what(?:'s| is) (?:the )?(?:difference|meaning|etiquette|rule|deadline|time limit|polite|(?:best|right|normal|usual) (?:time|moment|delay))\\b",
    "(?:est-ce que? ?(?:il faut|on|c'est|je dois|nous devons|un\\w*)|est-ce qu'(?:il faut|on|un\\w*)|est-ce (?:mal|impoli|poli|grave|correct|obligatoire|trop)|est-ce [a-z]+ d[e'])\\b", "c'est (?:quoi|quand|combien|(?:tres |trop |mal |si |plus |bien )?[a-z]+ (?:de |d'|si |que ))", "ca se (?:fait|dit|peut)\\b", "(?:dans|en|sous|avant|jusqu'a|a partir de|apres|pendant|au bout de) (?:quel\\w*|combien|quand)\\b", "comment (?:repond-on|(?:programmer|activer|desactiver|configurer|mettre|creer|annuler|arreter|automatiser|faire pour (?:programmer|activer|desactiver|annuler))\\b)", "(?:y a-t-il|existe-t-il)\\b", "(?:faut-il|dois-je|doit-on|devrais-je|devrait-on|peut-on|puis-je|vaut-il|est-il|pourquoi|quand|qui|combien|c'est quoi|a quel moment)\\b",
  ].join("|")})`,
);
/** « Can I reply to Luc that I agree? »: there it is, what to write. */
const SAYS_SO = /^(?:can (?:i|we)|puis-je|peut-on|est-ce que je peux) .*\b(?:reply|respond|answer|repondre)\b.* (?:that|que|qu'\w+) /;
/** « Is it rude to reply with just « ok »? », « faut-il répondre à un faire-part? »: a question on replying, and nothing to send. */
export function asksOfReplying(request: string): boolean {
  const all = sentencesOf(request).map((one) => plain(one));
  const asked = all.pop();
  // « My boss replied « noted ». Is that a bad sign? »: what happened, then the question.
  return asked !== undefined && /\?["»”]?\s*$/.test(request.trim()) && ON_REPLYING.test(asked) && !SAYS_SO.test(asked) && !all.some((one) => ORDER.test(one));
}

const A_REPLY = /\b(?:repl(?:y|ies|ied)|respond\w*|responses?|answer(?:s|ed|ing)?|repond\w*|reponses?)\b/;

/** One line for each clue. The heavier the clue, the less it can mean something else. */
const CLUES: ReadonlyArray<readonly [TaskKind, number, RegExp]> = [
  ["translate", 6, /\b(?:translat\w+|tradui\w*|traduction)\b/],
  ["translate", 5, /\b(?:put|turn|render|mets|mettre|passe|rends|rendre) (?:this|it|that|ca|cela|ceci|ce|cet|cette|le|la)\b.{0,20}\b(?:in(?:to)?|en) (?:english|french|anglais|francais)\b/],
  ["translate", 6, /\b(?:english|french) version\b|\bversion (?:anglaise|francaise)\b/],
  ["summary", 5, /\b(?:summar\w+|sum up|condense\w*|recap\w*|resum\w+|synthese|tl;?dr|key points|points? cles?)\b/],
  ["summary", 5, /\b(?:boil (?:this|it) down|pull out|essentiel|ressortir|takeaways)\b/],
  ["summary", 2, /\b(?:brief for|breve|bullets|puces)\b/],
  ["reply", 5, /\b(?:reply|respond|answer (?:him|her|them|this|the|that)|repond(?:s|ez|re)?|(?:une|la|ma) reponse (?:\w+ ){0,3}(?:a|au|aux))\b/],
  ["email", 4, /\b(?:e-?mails?|courriels?)\b/],
  ["email", 5, /\b(?:write to|ecri(?:s|re|vez) (?:en \w+ )?(?:a|au|aux))\b/],
  ["email", 3, /^(?:relance\w*|follow up|decline\w*|draft an? (?:inquiry|invitation|follow-up))\b|\b(?:relancer|decliner) /],
  ["email", 2, /\b(?:follow-up|petit mot|inquiry|apology)\b/],
  ["email", 4, /\b(?:write|draft|prepare\w*|redige\w*|ecri\w+)\b.{0,24}\b(?:messages?|invitations?|apology|confirmation)\b/],
  ["letter", 5, /\b(?:letters?|lettres?)\b/],
  ["report", 5, /\b(?:report|rapport|compte[- ]rendu|minutes|proces-verbal|memo|note de service|proposal|proposition)\b/],
  ["report", 4, /\b(?:prepare\w*|write|draft|redige\w*|ecris|fais)\b.{0,24}\b(?:notes?|briefing|bilan|paragraph\w*|texte)\b/],
  ["slides", 6, /\b(?:slides|slide ?show|deck|powerpoint|pptx?|diapos|diapositives|diaporama)\b/],
  ["slides", 6, /\b(?:make|create|prepare\w*|build|draft|write|fai(?:s|re|tes)|cree\w*|redige\w*|monte\w*)\b.{0,30}\bpresentation\b/],
  ["docqa", 3, /\b(?:cite\w*|passages?|sources?)\b/],
  ["sheet", 6, /\b(?:spreadsheet|excel|xlsx|formulas?|formules?|feuille de calcul|tableur|chiffrier)\b/],
  ["shorten", 5, /\b(?:shorten|shorter|cut (?:it|this) down|raccourci\w*|plus courte?|abreg\w*)\b/],
  ["simplify", 5, /\b(?:simplif\w*|simpler|plain language|plus simple|langage clair|vulgaris\w*)\b/],
  ["correct", 5, /\b(?:proofread|correct|fix|corrige\w*|spelling|typos?|orthographe|fautes)\b/],
  ["rewrite", 4, /\b(?:rewrite|rephrase|reword|reecri\w*|reformul\w*|refais|adapt\w*|polish|amelior\w*|improve)\b/],
  ["rewrite", 3, /\b(?:make (?:this|it|that)|turn this|break this|from this|rends|rendre|mettre|friendlier|warmer|clearer|catch\w+|accroch\w*|formel\w*|formal)\b/],
];

const WHOLE: ReadonlySet<TaskKind> = new Set(["email", "letter", "report", "summary", "slides"]);

export interface Ranked { kind: TaskKind; score: number }

/** Every kind with a clue, best first. */
export function rankKinds(input: TaskInput): Ranked[] {
  const text = plain(input.request);
  const scores = new Map<TaskKind, number>();
  const add = (kind: TaskKind, n: number): void => void scores.set(kind, (scores.get(kind) ?? 0) + n);
  for (const [kind, weight, pattern] of CLUES) {
    const at = text.search(pattern);
    // The act named first is the act; what comes later is often its object: « translate this letter ».
    if (at >= 0) add(kind, weight + (at < 12 ? 2 : 0));
  }
  // « Do I have to answer a letter from the bank? » names a letter, and asks for none.
  const onReplying = A_REPLY.test(text) && asksOfReplying(input.request);
  if (onReplying) for (const kind of ["reply", "letter", "email"] as const) scores.delete(kind);
  else if (!input.target && writesToSomeone(input.request)) add("email", 5);
  const material = input.sources.length > 0 || Boolean(input.target);
  const asks = onReplying || sentencesOf(input.request).some(isQuestion);
  if (asks) add(material ? "docqa" : "ask", 5);
  if (input.sources.some((s) => s.kind === "sheet") && /\b(?:totals?|totaux|somme|sum|average|moyenne|column|colonne)\b/.test(text) && !asks) add("sheet", 5);
  if (input.target && !asks) {
    add("rewrite", 1);
    // « Make this email warmer » changes the open text; it does not write a new one.
    for (const kind of WHOLE) if (/\b(?:this|the|ce|cet|cette|le|la)\b/.test(text) && scores.has(kind) && kind !== "summary") add(kind, -3);
  }
  if (scores.has("reply") && !material) add("email", 6);
  return [...scores].map(([kind, score]) => ({ kind, score })).sort((a, b) => b.score - a.score);
}

export function pickKind(input: TaskInput): { kind: TaskKind; sure: number } {
  if (input.hint) return { kind: input.hint, sure: 1 };
  const [first, second] = rankKinds(input);
  if (!first || first.score <= 1) {
    // Notes and an order without a known verb: « Smooth out my wording ». Something is to be written from them.
    const orders = sentencesOf(input.request).some((sentence) => ORDER.test(plain(sentence)));
    const kind = input.target || (input.sources.length && orders) ? "rewrite" : input.sources.length ? "docqa" : "ask";
    return { kind, sure: input.sources.length && !input.target ? 0.1 : countWords(input.request) < 4 ? 0.2 : 0.6 };
  }
  return { kind: first.kind, sure: Math.max(0, Math.min(1, (first.score - (second?.score ?? 0)) / first.score)) };
}
