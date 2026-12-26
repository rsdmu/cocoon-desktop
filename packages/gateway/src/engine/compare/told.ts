import { filesNamed } from "./said.js";

/** What people say around a request and that asks for nothing: a hello, a thank-you, where the files come from. On text without accents nor capitals. */
const HELLO = "(?:hi|hello|hey|good (?:morning|afternoon|evening|day)|bonjour|bonsoir|salut|allo|coucou|rebonjour)(?: (?:there|again|cocoon|a tous|tout le monde|a (?:toi|vous)))?";
const HELP = "(?:(?:for|pour|de) )?(?:(?:your|the|votre|ton) (?:help|aide|time|temps)|l'aide|everything|tout)";
export const THANKS = `(?:(?:many|mille|un grand) )?(?:thanks|thank you|thx|merci)(?: (?:so much|very much|a lot|a million|again|beaucoup|bien|infiniment|encore|in advance|d'avance|a l'avance|cocoon|a (?:toi|vous)|${HELP}))*`;
const BYE = "(?:have a (?:good|nice|great|lovely) (?:day|evening|night|week|weekend|week-end|one)|cheers|bye|goodbye|(?:kind |best )?regards|bonne (?:journee|soiree|semaine|fin de semaine|fin de journee)|bon week-end|au revoir|a bientot|cordialement|i hope you (?:are|'re) (?:well|doing well)|how are you|comment (?:ca va|vas-tu|allez-vous)|ca va)";
const COURTESY = new RegExp(`^(?:${HELLO}|${THANKS}|${BYE})(?![a-z0-9'-])`);

/** How far the text is only polite. */
export const courtesy = (text: string): number => COURTESY.exec(text)?.[0].length ?? 0;

/** One or two words, never a clause: « my landlord », « la ville de Gatineau » is « la ville » and « de Gatineau ». */
const OWNED = "(?:(?:the|my|our|his|her|their|an?|le|la|les|l'|mon|ma|mes|notre|nos|votre|vos|son|sa|ses|leurs?|une?|des) ?[a-z]+(?: [a-z]+)?|[a-z]+)";
const SENT = "(?:got|gotten|received|sent|given|gave|made|written|wrote|signed|found|prepared|changed|updated|revised|modified|corrected|redone|uploaded|attached|added|joined|shared|emailed|mailed|forwarded|returned|brought|drafted|kept|have)";
const ENVOYE = "(?:recu|envoye|donne|remis|fait|refait|ecrit|recrit|signe|trouve|prepare|change|modifie|revise|corrige|joint|ajoute|partage|transmis|retourne|apporte|redige|garde|obtenu|eu|televerse)(?:e?s?)";
const STORY = [
  `(?:i|we|${OWNED})(?:'ve|'s|'m| am| are| is| have| has| had)?(?: (?:just|now|also|finally|only|already))? (?:${SENT}|sending|attaching|sharing|get|send)(?: back)?(?: (?:me|us|you|back|here|(?:it )?to (?:me|us|you)))?`,
  `(?:j'ai|on a|nous avons|${OWNED} (?:(?:m'|nous |vous |t'|l')?(?:a|ont)))(?: (?:bien|juste|enfin|aussi|deja|seulement))? ${ENVOYE}`,
  `(?:je viens|on vient|nous venons|${OWNED} vient) (?:de |d')(?:(?:me|m'|nous|vous|te) ?)?(?:recevoir|envoyer|donner|remettre|signer|trouver|faire|refaire|ecrire|modifier|changer|corriger|transmettre|obtenir)`,
  "(?:je|on|nous) (?:vous |t'|te )?(?:envoie|envoyons|joins|joignons|partage|partageons|donne|donnons)",
  "(?:here(?:'s| is| are)|attached(?: here)?(?: is| are)?|enclosed(?: is| are)?|you(?:'ll| will)? find(?: attached| here)?|voici|voila|ci-jointe?s?|vous trouverez(?: ici| ci-jointe?s?)?)",
  "(?:just )?(?:got|received)(?: back)?|recu",
].map((form) => new RegExp(`^(?:${form})(?= )`));
const ANY = /^ (?:another|an|a|une|un)(?: (?:autre|other))?(?= )/;
const OF_ONE = /^ (?:of an?|of|d'une?) [a-z]+(?=[ .?!,;:]|$)/;
const FROM = /^ (?:from|by|through|with|de la part de|de la|de|du|des|d'|par|avec|in|dans|on|sur) ?(?:(?:the|my|our|his|her|their|le|la|les|l'|mon|ma|mes|notre|nos|votre|vos|son|sa|ses|leur) ?)?(?!what|which|who|how|que?\b|qui\b)[a-z]+(?=[ .?!,;:]|$)/;
const WHEN = /^,? (?:today|yesterday|tonight|just now|recently|this (?:morning|afternoon|evening|week|month|year)|last (?:night|week|month|year|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|(?:on )?(?:mon|tues|wednes|thurs|fri|satur|sun)day|aujourd'hui|hier(?: soir| matin)?|ce (?:matin|soir|mois-ci)|cet apres-midi|cette semaine|recemment|la semaine (?:derniere|passee)|le mois (?:dernier|passe)|(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?: (?:dernier|passe))?)(?![a-z0-9'-])/;

/** How far the text only says where the files come from: « My landlord sent me a new lease yesterday. » 0 when it does not. */
export function story(text: string): number {
  const start = Math.max(...STORY.map((form) => form.exec(text)?.[0].length ?? 0));
  if (!start) return 0;
  let at = start + (ANY.exec(text.slice(start))?.[0].length ?? 0);
  const thing = filesNamed(text.slice(at));
  if (!thing) return 0;
  at += thing;
  // « A new lease last week »: « last » is no age of the lease.
  if (text.slice(at - 5, at) === " last" && WHEN.test(text.slice(at - 5))) at -= 5;
  at += OF_ONE.exec(text.slice(at))?.[0].length ?? 0;
  for (let before = -1; before !== at; ) {
    before = at;
    at += (WHEN.exec(text.slice(at)) ?? FROM.exec(text.slice(at)))?.[0].length ?? 0;
  }
  return at;
}
