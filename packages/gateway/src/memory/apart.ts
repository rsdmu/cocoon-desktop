import { createEvidence } from "@cocoon/harness";
import { fold } from "../engine/language.js";
import { PLEASE, sentence } from "../engine/orders.js";

/**
 * « … that the hall is booked, write to Ana »: where what is told ends, and what is asked begins. A line too long is
 * read by the person and corrected; a request that nobody heard is lost. In doubt, both have all of it.
 */
export interface Parts {
  /** What is told, up to the request. */
  first: string;
  /** What is told, and the request with it when it stands in the same sentence. */
  all: string;
  rest: string;
  /** The request stands in the sentence that tells. */
  joined: boolean;
  /** Perhaps not a request: « I open the shop and prepare the orders ». */
  unsure: boolean;
}

const LINK = /\s*(?:[,;:–—]|\s-\s)\s*(?:(?:and|so|then|but|et|puis|pis|donc|alors|mais)(?: (?:then|so|puis|alors|donc))?\s+)?|\s+(?:and|so|then|but|et|puis|pis|donc|alors|mais)(?: (?:then|so|puis|alors|donc))?\s+/g;
/** Said to Cocoon, and to nobody else. */
const TO_YOU = /^(?:please|pls|now|svp|stp|s'il (?:te|vous) plait|maintenant|(?:can|could|will|would) you|(?:peux|pourrais)-tu|(?:pouvez|pourriez)-vous|tu (?:peux|pourrais)|vous (?:pouvez|pourriez)|i(?:'d| would) like you to|i (?:want|need) you to|(?:j'aimerais|je veux|je voudrais) que (?:tu|vous))\b/;

/** What Cocoon is asked for. */
const WORK = /^(?:(?:re)?write|draft|compose|create|prepare|send|reply|respond|translate|correct|proofread|edit|revise|rephrase|reword|shorten|simplify|summari[sz]e|condense|improve|explain|suggest|propose|generate|compare|calculate|(?:re)?ecri(?:s|re|vez)|redige[rz]?|compose[rz]?|cree[rz]?|(?:re)?fai(?:s|re|tes)|prepare[rz]?|envo(?:ie|yer|yez)|repond(?:s|re|ez)|tradui(?:s|re|sez)|corrige[rz]?|revise[rz]?|reformule[rz]?|raccourci(?:s|r|ssez)|simplifie[rz]?|resume[rz]?|ameliore[rz]?|explique[rz]?|suggere[rz]?|propose[rz]?|genere[rz]?|compare[rz]?|calcule[rz]?|ajoute[rz]?|enleve[rz]?|retire[rz]?|supprime[rz]?|remplace[rz]?|change[rz]?|trouve[rz]?|cherche[rz]?|verifie[rz]?|donne[rz]?|montre[rz]?|dis|dites|demande[rz]?|remercie[rz]?|invite[rz]?|previens|prevenez|avise[rz]?|aide[rz]?|planifie[rz]?|decri(?:s|re|vez)|adapte[rz]?|mets|mettez|termine[rz]?|continue[rz]?|complete[rz]?|rends|rendez)\b(?! (?:of|and|or|et|ou|a \d)\b)/;
const THING = "(?:the|this|that|these|those|it|them|an?|my|our|your|his|her|their|me|us|him|all|every|each|some)";
/** Also names of things, « the phone and email of Luc »: something must follow. */
const DO = new RegExp(`^(?:make|tell|ask|thank|invite|remind|warn|inform|let|fix|change|replace|remove|delete|add|insert|update|adjust|adapt|turn|convert|find|check|verify|describe|list|show|give|recommend|help|plan|schedule|book|organi[sz]e|count|sort|fill(?: in| out)?|finish|continue|complete|build|design|print|call|email|text|pick|choose|put|set|move|include|mention|say|read|use|keep|take|sign|polish|look(?: up| for| at)?) (?:${THING}|sure|\\d+|up|out)\\b`);
const NAMES_WHO = /^(?:make|tell|ask|thank|invite|remind|warn|inform|give|show|help|call|email|text|find) \p{Lu}/u;
/** Any other verb with what it acts on: « soften the end », « numérote les pages »; not what makes a fact go on. */
const NO_ORDER = "(?:the|and|but|with|from|into|onto|near|over|under|about|for|not|only|both|also|even|than|then|when|where|which|who|whose|what|why|how|because|since|while|until|unless|though|although|before|after|during|between|behind|except|without|like|love|hate|prefer|live|work|open|close|cost|eat|speak|play|drive|own|pay|earn|have|had|has|need|want|know|sell|see|take|bring|keep|get|got|run|teach|share|rent|use|took|gave|found|sent|told|lost|bought|brought|paid|sold|wrote|said|saw|made|kept|left|met|went|came|did|was|were|are|is|will|can|must|should|would|could|may|might|dans|sous|entre|derriere|autres?|notre|votre|quatre|contre|apres|vers|sans|depuis|comme|chez|assez|toutes?|elles?|presque|jamais|plus|moins|mais|pas|celles?|puisque|lorsque|que|aimes?|adore|deteste|prefere|habite|travaille|ouvre|ferme|coute|reste|arrive|commence|dure|mange|parle|joue|porte|possede|gagne|loue|partage|garde|quitte|visite|enseigne|connais|suis|es|est|sommes|sont|as|avons|prends|conduis|vends|dois|fus|rue|place|avenue|route)";
const ACTS = new RegExp(`^(?!${NO_ORDER}\\b)(?:[a-z]{3,}(?<!s|ed|ing|ly) ${THING}|[a-z]{2,}(?:e|s) (?:le|la|les|un|une|ce|cet|cette|ces|mon|ma|mes|ton|ta|tes|tout)|[a-z]{2,}ez|[a-z]{2,}-(?:moi|nous|le|la|les|lui|leur))\\b`);
const ON_THE_TEXT = /^(?:\w+(?: (?:down|up))? (?:this|it|(?:the|this|my) (?:text|letter|e-?mail|message|document|page|paragraph|report|draft|title|intro\w*|summary))|\w+(?:-| )(?:le|la|les|ce|cet|cette|ca|l'|(?:le|la|l'|ce|cet|cette|mon|ma) ?(?:texte|lettre|courriel|message|document|page|paragraphe|rapport|brouillon|titre|intro\w*|resume)))(?=[\s.,!?]*$| (?:in|into|to|as|for|more|en|au|a|pour|plus)\b)/;

/** « The gate closes at 9 and write … »: with one thing that « closes », « write » can only be an order. */
const ONE = /\b(?:is|was|has|isn't|wasn't|hasn't)\b|^(?:(?:the|my|our|your|his|her|their|this|that) )?(?!(?:the|my|our|your|his|her|their|this|that|les?|la|une?|on|ce)\b)[\w'-]*[^\W s] [a-z]{2,}s\b/;
const TWO_VERBS = /\b(?:to|must|should|can|will|would|could|may|might|can't|won't|doesn't|does|did|let|lets|helps?) \w/;
const ORDERED = /^(?:[a-z]+ez|(?:re)?ecris|reponds|traduis|(?:re)?fais|dis|mets|raccourcis|previens|decris|rends|[a-z]+-(?:moi|nous|le|la|les|lui|leur))\b/;
/** « La salle est réservée, rédige … »: after « est » and a comma, no list of what someone does. */
const STATE = /^[^,]*\b(?:est|sont|sera|etait|is|are|was|were)\b[^,]*$/;
const isClear = (order: string, before: string): boolean =>
  ONE.test(before) && !TWO_VERBS.test(before) && !/[a-z]+ez\b|\b(?:le|la|les|une?|du|au)\b/.test(before)
    ? true
    : ORDERED.test(order) && !(/^[a-z]+(?:ez|tes)\b/.test(order) ? /\bvous\b/ : /\b(?:je|tu)\b|\bj'/).test(before);

/** « Always use tu, and sign Ana »: one wish that goes on. */
const WISH = /^(?:from now on|in future|a partir de maintenant|dorenavant|desormais|a l'avenir)$|^(?:.{0,30}, )?(?:(?:always|never|toujours|jamais|no|pas|use|sign|say|write|call|avoid|keep|utilise[rz]?|signe[rz]?|dis|ecris|appelle|evite[rz]?|garde[rz]?|tutoie|vouvoie|ne|don't|do not)\b|n'|(?:i|we|je|on|nous|j') ?(?:always|never|prefer|like|aime))/;
const GOES_ON = /^(?:use|sign|say|call|avoid|keep|put|start|begin|end|finish|be|utilise[rz]?|signe[rz]?|dis|dites|appelle[rz]?|evite[rz]?|garde[rz]?|mets|mettez|commence[rz]?|termine[rz]?|finis\w*|sois|soyez|(?:write|ecri\w+|repond\w*|reply|answer) (?:in|en|short|long|simpl\w*|as|like|court|comme|everything|tout))\b/;
const WONDERS = /^(?:what|how|why|comment|pourquoi|combien|qu'est-ce|que (?:dois|puis|faire|dire))\b/;
const ASKS = /^(?:who|what|how|why|when|where|which|is|are|do|does|can|could|should|qui|que|qu'|quoi|comment|pourquoi|quand|ou|quel\w*|est-ce|combien)\b/;

function orderAt(clause: string, before: string, link: string, written: string, politely: boolean): "clear" | "perhaps" | null {
  const order = clause.replace(PLEASE, "");
  if (!order) return null;
  if (/\?\s*$/.test(clause)) {
    if (politely ? ASKS.test(order) : sentence(clause) === "question") return politely ? "perhaps" : "clear";
  }
  if (WONDERS.test(order) || sentence(clause) === "wish") return "perhaps";
  if (/^\p{Lu}/u.test(written)) return null;
  const known = WORK.test(order) || DO.test(order) || NAMES_WHO.test(written.slice(clause.length - order.length));
  if (!known && !ACTS.test(order)) return null;
  if (WISH.test(before) && GOES_ON.test(order)) return null;
  return ON_THE_TEXT.test(order) || (known && (TO_YOU.test(clause) || isClear(order, before) || (STATE.test(before) && /[,;:–—-]\s*$/.test(link)))) ? "clear" : "perhaps";
}

/** The first request of a sentence that tells something. What stands in quotes is said, not asked. */
function requestIn(line: string, politely: boolean): { from: number; to: number; clear: boolean } | null {
  const said = fold(line).replace(/«[^»]*»|“[^”]*”|"[^"]*"/g, (quote) => `"${"_".repeat(quote.length - 2)}"`);
  if (said.length !== line.length) return null;
  for (const link of said.matchAll(LINK)) {
    const to = link.index + link[0].length;
    const found = orderAt(said.slice(to), said.slice(0, link.index), link[0], line.slice(to), politely);
    if (found) return { from: link.index, to, clear: found === "clear" };
  }
  return null;
}

const evidence = createEvidence();
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** Is one of these sentences, or lines, a request? */
export const asksIn = (text: string): boolean =>
  text.split("\n").flatMap((line) => evidence.sentences(line)).some((one) => /\?\s*$/.test(one) || [WORK, DO].some((verb) => verb.test(fold(one).trim().replace(PLEASE, ""))));

/** What the memory is told, a sentence and the facts that follow it, and what is asked after. `politely`: « Can you remember that …? » */
export function apart(words: string, politely: boolean): Parts {
  const [head = "", ...others] = evidence.sentences(words);
  const kind = others.map((one) => sentence(fold(one).trim()));
  const facts = kind.findIndex((one) => one !== "fact");
  const end = facts < 0 ? others.length : facts;
  const told = [head, ...others.slice(0, end)];
  const more = others.slice(end).filter((_, i) => kind[end + i] !== "talk");
  const all = told.join(" ");
  for (const [i, one] of told.entries()) {
    const found = requestIn(one, politely);
    if (found) return { first: [...told.slice(0, i), one.slice(0, found.from)].join(" "), all, rest: [capital(one.slice(found.to)), ...told.slice(i + 1), ...more].join(" "), joined: true, unsure: !found.clear };
  }
  return { first: all, all, rest: more.join(" "), joined: false, unsure: false };
}
