import { createEvidence, understand, type TaskKind } from "@cocoon/harness";
import { fold } from "../engine/language.js";
import { sentence } from "../engine/orders.js";

/**
 * « Remember that … », « Forget … »: what the person asks of the memory, read by code. Only at the head of what they
 * type: further on, the same words may stand in a letter that they pasted.
 */
export type Asked =
  | { act: "keep"; words: string; rest: string }
  | { act: "forget"; words: string; rest: string }
  /** « Remember this file », a list, a whole page: not their own words, or not one thing. */
  | { act: "refuse"; why: "typed" | "one" | "all" };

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
const OF_A_FACT = /^,? (?=(?:my|we|our|the|there|it|he|she|they|his|her|their|\p{L}+'s|je|j'|mon|ma|mes|on|nous|notre|nos|le|la|les|l'|il|elle)\b)/u;
const ASKS = /^,? ?(?:what|when|who|whom|where|how|why|which|if|whether|me|us|ce qu|quand|qui|ou|comment|pourquoi|si|quel|combien|de (?:ce|quoi|quand|moi|nous|la fois))\b/;
/** Something else than words of theirs: « this file », « everything in this page », « what he wrote ». */
const NOT_TYPED = /^,? ?(?:this|that|it|these|those|all(?: of)? (?:this|that|it)|everything|ceci|cela|ca|tout(?: ca| cela| ceci)?|(?:all |everything )?(?:of |in |from )?(?:this|that|these|the attached|ce|cet|cette|ces)(?: \w+)? ?(?:file|document|page|e-?mail|message|letter|text|conversation|answer|sheet|pdf|fichier|courriel|lettre|texte|reponse|feuille))[\s.!?]*$/;
const TOLD_ALL = /^(?:forget|delete|erase|clear|oublie[rz]?|efface[rz]?|supprime[rz]?|vide[rz]?) (?:(?:everything|all)(?: (?:that )?(?:you (?:know|remember|kept)|about me|in (?:your|the) memory)\b.*)?|(?:(?:all )?(?:your|the|my) )memor(?:y|ies)|tout(?: ce que (?:tu|vous) .*)?|(?:toute )?(?:la|ta|votre|ma) memoire)[\s.!]*$/;
const FORGET = /^(?:(?:forget|stop remembering|(?:don't|do not) remember|no longer remember|oublie[rz]?|ne (?:retiens|retenez) (?:pas|plus))(?: (?:that|about|the fact that|qu(?:e |')|le fait que))?|(?:remove|delete|erase|take|enleve[rz]?|retire[rz]?|supprime[rz]?|efface[rz]?) (?=.*\b(?:from|of|de) (?:your|the|ta|la|votre) memo(?:ry|ire)\b)) ?/;
const FROM_IT = / (?:from|out of|de) (?:your|the|ta|la|votre) memo(?:ry|ire)[\s.!]*$/;

/** The work that a text of their own is waiting for: « Remember that the gate closes at 9. Translate this. » */
const ON_WORDS: ReadonlySet<TaskKind> = new Set(["translate", "correct", "rewrite", "shorten", "simplify", "summary", "reply"]);
const THEN = /(?:,|;)? (?:and|then|and then|et|puis|et puis) (?=(?:please |now |also |maintenant )?(?:write|draft|send|make|prepare|create|ecris|ecrivez|redige[rz]?|envoie|envoyez|prepare[rz]?|fais|faites|cree[rz]?) (?:an?|the|my|me|to|it|un|une|la|le|les|a|au|moi|mon|ma)\b)/;

const evidence = createEvidence();
/** `fold` keeps the place of each letter of these two languages, but for a letter written in two signs. */
const plain = (text: string): string => fold(text);
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** « “The office closes at 4.” »: without what is around it. The dot of « p.m. » stays, and quotes that are not around it all. */
function bare(text: string): string {
  const line = text.replace(/^[\s:,-]+/, "").trimEnd();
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
  if (TOLD_ALL.test(head)) return { act: "refuse", why: "all" };
  const forget = FORGET.exec(head);
  if (forget) {
    const { first, rest } = apart(text.slice(polite + forget[0].length));
    const words = bare(first.replace(new RegExp(FROM_IT.source, "i"), ""));
    return /\n/.test(words) ? null : { act: "forget", words, rest };
  }
  const keep = KEEP.exec(head);
  if (!keep) return null;
  const after = head.slice(keep[0].length);
  if (NOT_TYPED.test(after)) return { act: "refuse", why: "typed" };
  const link = THAT.exec(after) ?? (ASKS.test(after) ? null : ALWAYS_TO.exec(after) ?? (hasText ? null : WRITE_SO.exec(after)) ?? (/\?\s*$/.test(after) ? null : OF_THEM.exec(after) ?? (after.trim().split(/\s+/).length < 4 ? null : OF_A_FACT.exec(after))));
  if (!link) return null;
  const words = text.slice(polite + keep[0].length + link[0].length).trim();
  return words ? told(words, hasText) : { act: "refuse", why: "typed" };
}

/** What the memory is told, a sentence and the facts that follow it, and what is asked after. */
function apart(words: string): { first: string; rest: string } {
  const [head = "", ...others] = evidence.sentences(words);
  const facts = others.findIndex((one) => sentence(plain(one).trim()) !== "fact");
  const more = others.slice(facts < 0 ? others.length : facts).filter((one) => sentence(plain(one).trim()) !== "talk");
  const all = [head, ...others.slice(0, facts < 0 ? others.length : facts)].join(" ");
  const cut = THEN.exec(plain(all));
  return { first: cut ? all.slice(0, cut.index) : all, rest: [...(cut ? [capital(all.slice(cut.index + cut[0].length))] : []), ...more].join(" ") };
}

function told(words: string, hasText: boolean): Asked | null {
  // Several lines are a list or a page, and nobody knows where the person's own words end.
  if (/\n/.test(words)) return { act: "refuse", why: "one" };
  const { first, rest } = apart(words);
  const line = capital(bare(first));
  if (rest && !hasText && ON_WORDS.has(understand({ request: rest, ui: "en", today: "", sources: [] }).kind)) return null;
  return line.length > LONGEST ? { act: "refuse", why: "one" } : line ? { act: "keep", words: line, rest } : null;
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
