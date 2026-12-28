import { createEvidence, understand, type TaskKind } from "@cocoon/harness";
import { fold } from "../engine/language.js";
import { apart, asksIn, capital } from "./apart.js";

/**
 * « Remember that … », « Forget … »: what the person asks of the memory, read by code. Only at the head of what they
 * type: further on, the same words may stand in a letter that they pasted.
 */
export type Asked =
  /** `rest`: what else is asked, or the whole message when code cannot tell it apart. `all`: the same, when nothing can be kept. */
  | { act: "keep"; words: string; rest: string; all: string }
  | { act: "forget"; words: string; rest: string }
  /** « Remember this file », a list, a whole page: not their own words, or not one thing. */
  | { act: "refuse"; why: "typed" | "one" | "all"; rest: string };

/** One thing is a sentence or two. */
export const LONGEST = 300;

const POLITE = /^(?:(?:please|pls|hi|hello|hey|ok(?:ay)?|cocoon|so|also|and|(?:can|could|would|will) you(?: please)?|i(?:'d like| want| need) you to|s'il (?:te|vous) plait|svp|stp|bonjour|salut|allo|et|aussi|(?:peux|pourrais)-tu|(?:pouvez|pourriez)-vous|tu (?:peux|pourrais)|vous (?:pouvez|pourriez)|(?:j'aimerais|je veux|je voudrais) que (?:tu|vous))[\s,:!]+)+/;
const KEEP = /^(?:(?:always |just )?(?:remember|memori[sz]e)|keep in mind|bear in mind|(?:don't|do not|never) forget|(?:save|add|put) (?:to|in) (?:your |the )?memory|make a (?:mental )?note(?: of)?|(?:re)?tiens bien|retiens|retenir|retenez|souviens-toi|souvenez-vous|(?:te|vous) souvenir|rappelle-toi|rappelez-vous|n'oublie[rz]? (?:pas|jamais)|garde[rz]? en (?:memoire|tete)|memorise[rz]?|prends (?:en )?note|(?:ajoute|enregistre|mets|mettez)[rz]? (?:en|dans|a) (?:(?:la|ta|votre) )?memoire)(?=[\s:,]|$)/;
/** « … that », « … que », « …: ». */
const THAT = /^(?:(?: (?:this|that|the following|one thing|ceci|une chose))? ?:\s*| that (?!(?:time|day|night|week|month|year|summer|winter|letter|e-?mail|file|one|thing|trip|place|guy|man|woman)\b)|,? qu(?:e |'))/;
/** « Remember to use tu », « retiens de toujours signer Ana ». « Don't forget to add the date » is about the work at hand. */
const ALWAYS_TO = /^ (?:to |d(?:e |'))(?=(?:always|never|toujours|ne jamais|jamais)\b)/;
const WRITE_SO = /^ (?:to |d(?:e |'))(?=(?:use|sign|say|call|write|avoid|keep|speak|answer|utiliser|employer|signer|dire|appeler|ecrire|eviter|garder|parler|repondre|tutoyer|vouvoyer)\b)/;
const OF_THEM = /^,? (?=(?:i|i'm|i've|we're|je|j')\b)/;
const OF_A_FACT = /^,? (?=(?:my|we|our|the|there|it|he|she|they|his|her|their|\p{L}+'s|je|j'|mon|ma|mes|on|nous|notre|nos|le|la|les|l'|il|elle)\b|(?!th[ai][st]\b)\p{L}+(?: \p{L}+)? (?:is|was|has|likes|lives|works|est|aime|habite|travaille)\b)/u;
const ASKS = /^,? ?(?:what|when|who|whom|where|how|why|which|if|whether|me|us|ce qu|quand|qui|ou|comment|pourquoi|si|quel|combien|de (?:ce|quoi|quand|moi|nous|la fois))\b/;
/** Something else than words of theirs: « this file », « everything in this page », « what he wrote ». */
const NOT_TYPED = /^,? ?(?:this|that|it|these|those|all(?: of)? (?:this|that|it)|everything|ceci|cela|ca|tout(?: ca| cela| ceci)?|(?:all |everything )?(?:of |in |from )?(?:this|that|these|the attached|ce|cet|cette|ces)(?: \w+)? ?(?:file|document|page|e-?mail|message|letter|text|conversation|answer|sheet|pdf|fichier|courriel|lettre|texte|reponse|feuille))[\s.!?]*$/;
const TOLD_ALL = /^(?:forget|delete|erase|clear|oublie[rz]?|efface[rz]?|supprime[rz]?|vide[rz]?) (?:(?:everything|all)(?: (?:that )?(?:you (?:know|remember|kept)|about me|in (?:your|the) memory)\b.*)?|(?:(?:all )?(?:your|the|my) )memor(?:y|ies)|tout(?: ce que (?:tu|vous) .*)?|(?:toute )?(?:la|ta|votre|ma) memoire)[\s.!]*$/;
const FORGET = /^(?:(?:forget|stop remembering|(?:don't|do not) remember|no longer remember|oublie[rz]?|ne (?:retiens|retenez) (?:pas|plus))(?: (?:that|about|the fact that|qu(?:e |')|le fait que))?|(?:remove|delete|erase|take|enleve[rz]?|retire[rz]?|supprime[rz]?|efface[rz]?) (?=.*\b(?:from|of|de) (?:your|the|ta|la|votre) memo(?:ry|ire)\b)) ?/;
const FROM_IT = / (?:from|out of|de) (?:your|the|ta|la|votre) memo(?:ry|ire)[\s.!]*$/;

/** « My old address », « que je travaille le mardi »: of the person, and so of the memory; « the budget » is of the work. */
export const isOfThem = (words: string): boolean => /^(?:that |about |que |qu')?(?:i|my|we|our|je|j'|mon|ma|mes|notre|nos|nous)\b/.test(fold(words));
/** The work that a text of their own is waiting for. */
const ON_WORDS: ReadonlySet<TaskKind> = new Set(["translate", "correct", "rewrite", "shorten", "simplify", "summary", "reply"]);
const evidence = createEvidence();
/** `fold` keeps the place of each letter of these two languages, but for a letter written in two signs. */
const plain = (text: string): string => fold(text);
/** « …, please », « …, d'accord ? »: said to Cocoon, and no part of what is told. */
const TAIL = /(?:,\s*(?:ok(?:ay)?|right|thanks?(?: you)?|merci(?: beaucoup)?|hein|d['’]accord)|,?\s+(?:please|svp|stp|s['’]il (?:te|vous) pla[iî]t))[\s.!?]*$/iu;
/** « “The office closes at 4.” »: without what is around it. The dot of « p.m. » stays, and quotes that are not around it all. */
function bare(text: string): string {
  const line = text.replace(/^[\s:,-]+/, "").replace(TAIL, "").trimEnd();
  const inside = /^(?:«([^«»]*)»|“([^“”]*)”|"([^"]*)")[.!?]*$/.exec(line);
  const said = (inside ? inside.slice(1).find((one) => one !== undefined)! : line).trim();
  return (/\.\p{L}\.$/u.test(said) ? said : said.replace(/[.!?]+$/, "")).trim();
}

/** Is there a text here, in the open or in the files, that the rest of the message can be about? */
export function askedOf(typed: string, hasText: boolean): Asked | null {
  const text = typed.normalize("NFC").trim();
  const said = plain(text);
  if (said.length !== text.length || text.length > 4 * LONGEST) return null;
  const polite = POLITE.exec(said)?.[0].length ?? 0;
  const head = said.slice(polite);
  if (TOLD_ALL.test(head)) return { act: "refuse", why: "all", rest: "" };
  const forget = FORGET.exec(head);
  if (forget) {
    const { first, rest, joined, unsure } = apart(text.slice(polite + forget[0].length), false);
    const words = bare(first.replace(new RegExp(FROM_IT.source, "i"), ""));
    if (/\n/.test(words)) return null;
    // « Forget the budget, just write the intro » is about the work; « forget that Luc is away, and write to Ana » is not.
    if (joined && !isOfThem(words) && !(/(?:that|que|qu') ?$/.test(forget[0]) && /\S \S+ \S/.test(words))) return null;
    return { act: "forget", words, rest: unsure ? text : rest };
  }
  const keep = KEEP.exec(head);
  if (!keep) return null;
  const after = head.slice(keep[0].length);
  if (NOT_TYPED.test(after)) return { act: "refuse", why: "typed", rest: "" };
  const link = THAT.exec(after) ?? (ASKS.test(after) ? null : ALWAYS_TO.exec(after) ?? (hasText ? null : WRITE_SO.exec(after)) ?? (/\?\s*$/.test(after) ? null : OF_THEM.exec(after) ?? (after.trim().split(/\s+/).length < 4 ? null : OF_A_FACT.exec(after))));
  if (!link) return null;
  const words = text.slice(polite + keep[0].length + link[0].length).trim();
  return words ? told(words, text, hasText, /\b(?:you|tu|vous|to)\b/.test(said.slice(0, polite))) : { act: "refuse", why: "typed", rest: "" };
}

function told(words: string, text: string, hasText: boolean, politely: boolean): Asked | null {
  const tooMuch: Asked = { act: "refuse", why: "one", rest: asksIn(words) ? text : "" };
  // Several lines are a list or a page, and nobody knows where the person's own words end.
  if (/\n/.test(words)) return tooMuch;
  const { first, all, rest, joined, unsure } = apart(words, politely);
  const line = capital(bare(unsure ? all : first));
  // « Remember that the gate closes at 9. Translate this. »: a text of someone, which waits for its translation.
  if (rest && !joined && !hasText && ON_WORDS.has(understand({ request: rest, ui: "en", today: "", sources: [] }).kind)) return null;
  if (line.length > LONGEST) return tooMuch;
  return line ? { act: "keep", words: line, rest: unsure ? text : rest, all: unsure ? text : rest && `${line}. ${rest}` } : null;
}

/** « Signe toujours … », « n'écrivez jamais … »: in French the verb comes first. */
const LASTING_ORDER = /^(?:non,? )?(?:ne |n')?(?:\p{L}{2,}ez|dites|faites|signe|ecris|redige|reponds|utilise|emploie|mets|ajoute|garde|fais|commence|termine|finis|parle|dis|appelle|evite|traduis|tutoie|vouvoie|laisse|adresse|choisis|donne|arrondis)(?:-(?:moi|nous|les?|la))? (?:toujours|jamais) /u;
const LASTING = /^(?:(?:no|non),? )?(?:(?:from now on|always|never|in future|henceforth|a partir de maintenant|dorenavant|desormais|a l'avenir|toujours|jamais)\b|(?:.{3,80}) (?:from now on|every time|each time|in future|a partir de maintenant|dorenavant|desormais|chaque fois|a l'avenir)[\s.!]*$|(?:i|we|je|on|nous) (?:always|never|usually|prefer|prefere|preferons|(?:\w+ )?(?:toujours|jamais)) )/;
/** « Always "client", not "customer" », « from now on, keep my letters short »: a lasting wish, that nobody asked to keep. */
export function lastingIn(typed: string): string | null {
  const text = typed.normalize("NFC").trim();
  const said = plain(text);
  if (said.length !== text.length || text.length > 160 || /[\n?]/.test(text) || evidence.sentences(text).length > 1 || !(LASTING.test(said) || LASTING_ORDER.test(said))) return null;
  return capital(bare(text.slice(/^(?:no|non),? /.exec(said)?.[0].length ?? 0)));
}
