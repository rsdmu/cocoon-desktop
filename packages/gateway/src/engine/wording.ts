import { saysOtherwise } from "./itself.js";
import { fold, keywords } from "./language.js";
import { PLEASE, sentence, sentencesOf } from "./orders.js";

/**
 * Orders that can only be about the wording of the open letter or email: « mention that the hall is
 * heated », « sign it from Rosa », « vouvoie-la ». Code knows them, so no model is asked and a small
 * computer proposes the change as a large one does. Any other verb stays a doubt.
 */

/** One of these after « tell » or « ask »: the person who reads the text. « Tell me » wants an answer. */
const READER = "(?:him|her|them|everyone|everybody)";
const ENGLISH = [
  "(?:mention|soften|reword|trim|tighten|shorten|underline|bold|italici[sz]e|capitali[sz]e|indent|cent(?:er|re)|personali[sz]e|apologi[sz]e)",
  "say (?:that|we|we're|i|i'm|he|she|it's|they|the|my|our|thanks|thank you|sorry)",
  `(?:tell|remind|let) ${READER}`,
  `(?:ask|thank|invite|congratulate) ${READER}`,
  "(?:give|find) (?:it|this|the (?:e-?mail|letter|text|note|message)) an? (?:\\w+ ){0,2}(?:title|subject|heading|ending|closing|greeting|opening|intro\\w*)",
  "sign (?:it|this|off|from|as|with)",
  "(?:end|finish|close|start|begin|open) (?:(?:it|this|the (?:e-?mail|letter|text|note|message)) )?(?:with|by|on)",
  "use (?:\\w+ ){0,2}(?:words?|sentences?|bullets?|tone|language|names?)",
  "leave out",
];
const ENDING = "(?:e|es|er|ez|s|t|sez|r|re|)";
const FRENCH = [
  `(?:mentionn|precis|rajout|gliss|aer|alleg|attenu|nuanc|insist|soulign|centr|numerot|feminis|tutoi|vouvoi|personnalis|etoff)${ENDING}(?![- ](?:moi|nous)\\b)`,
  `(?:sign|excus|remerci|invit)(?:e|es|er|ez)(?:[- ](?:le|la|les|l'|moi|en|de|du|ca|cette|ce|a|au|avec|comme)\\b|(?= \\p{L}))`,
  "(?:dis|dites|demande[rz]?|rappelle[rz]?|souhaite[rz]?|propose[rz]?|offre[rz]?)[- ](?:lui|leur)",
  "(?:termine[rz]?|fini[st]|finir|finissez|conclu[st]?|commence[rz]?|debute[rz]?)(?: (?:la lettre|le (?:courriel|texte|message|mot)|ca))? (?:par|avec|en|sur)",
  "donne[rz]?[- ]lui un (?:\\w+ ){0,2}(?:titre|objet|debut)",
  "(?:dis|dites|dire|indique[rz]?|ecri[st]|ecrire|ecrivez) qu(?:e(?! (?:tu|vous)\\b)|'\\w+)",
];
/** Verbs for many things: « move the second paragraph up », « raise both prices by 10% », and « move the meeting to Friday in my calendar ». */
const HANDLES = new RegExp(`^(?!\\S+ pas\\b|double[- ]check)(?:(?:cut|drop|scrap|split|break|merge|move|swap|switch|reorder|rearrange|rename|spell|warm|tone|lighten|tidy|loosen|liven|raise|increase|lower|reduce|decrease|double|triple|halve|bump|push|shift|postpone|reschedule|delay|address|bring(?=.* (?:forward|up|down)\\b)) (?=(?:it|this|that|these|those|the|my|our|both|up|down|out|all|any)\\b)|(?:effac|elimin|deplac|invers|separ|scind|fusionn|renomm|coup|ot|augment|hauss|baiss|diminu|redui|doubl|tripl|report|repouss|retard|devanc|avanc|decal|adress)${ENDING}(?![- ](?:moi|nous|du|de|des)\\b|\\w)[- ])(.+)$`);
const OF_THE_TEXT = /^(?:(?:up|down|out) )?(?:it|this|that|these|those|both|all|le|la|les|ca|cela|tout)(?:$|[\s.,!]*$| (?:up|down|out|in|into|a|au|de|en|un peu|to|for|by|back|until)\b)|\b(?:paragraph|sentence|line|word|title|heading|subject|greeting|closing|ending|signature|letter|e-?mail|text|table|list|bullet|tone|date|time|price|amount|name|intro\w*|paragraphe|phrase|ligne|mot|titre|objet|salutation|formule|conclusion|lettre|courriel|texte|tableau|liste|ton|heure|prix|montant|nom)s?\b/;
const ELSEWHERE = /\b(?:calendars?|agendas?|calendriers?|reminders?|rappels?|files?|folders?|fichiers?|dossiers?|inbox|desktop|for me|pour moi)\b/;

/** « Efface pas l'article 6 » wants it left there. */
const ORDER = new RegExp(`^(?!\\S+ pas\\b)(?:${[...ENGLISH, ...FRENCH].join("|")})(?![\\p{L}])`, "u");
/** « The subject should say it's an interview », « le titre devrait mentionner la date ». */
const SHOULD_SAY = /^(?:it|this|(?:the|l[ea']|cette|this|ce) ?(?:[\w-]+ )?(?:subject|title|heading|greeting|e-?mail|letter|line|paragraph|objet|titre|lettre|courriel|ligne|paragraphe)(?: line)?|ca) (?:should|must|needs to|has to|devrait|doit) (?:also |aussi )?(?:say|mention|read|end|start|begin|explain|dire|mentionner|finir|commencer|expliquer)\b/;
/** « It's too wordy, … », « c'est un peu sec, … »: said of a text and of nothing else. */
const TOO = /^(?:(?:it|this|that)(?:'s| is| sounds| reads| feels)|c'est|ca sonne|ca fait) (?:(?:(?:a bit|a little|un peu|way|much|beaucoup|bien) )?(?:too|trop)|a bit|a little|un peu) (?:long|short|wordy|formal|stiff|pushy|casual|vague|harsh|court|formel|sec|raide|insistant|familier)\b/;
const TO_READER = new RegExp(`^(?:(?:tell|remind|thank) ${READER}\\b|(?:dis|dites|rappelle[rz]?)[- ](?:lui|leur)\\b|(?:dis|dites) qu(?:e\\b|'))`);
/** After a fact and a comma, only what names the text or its reader: « I'm leaving, sign it from Omar », « je la connais peu, vouvoie-la ». */
const POINTS_AT_IT = /^\S+[- ](?:it|this|him|her|them|le|la|les|lui|leur)\b/;

/** « The large plots now cost $45 »: what the text speaks of is no longer as it says. */
const NO_LONGER = /^(?!.*\b(?:i|je|j'\w+)\b).*\b(?:now|maintenant|desormais|finalement|dorenavant)\b/;

/** « Last year the room was $70 », « if it is on March 12 »: not said of the text. */
const NOT_OF_IT = /^(?:if|when|unless|si|s'|quand)\b|\b(?:i|je|last|dernier|derniere|passee?)\b|\bj'|\b(?:was|were|etait|etaient)\b(?! (?:moved|changed|postponed|rescheduled|pushed|delayed|raised|lowered))/;

const OOPS = /^(?:sorry|my mistake|oops|oups|desolee?|pardon)\b[\s,!:.]*/;

/** « Postpone my meeting with Ana to Friday »: a day of the person, unless the text speaks of each word of it. */
const MY_DAY = /^(?:move|push|shift|postpone|reschedule|delay|bring|report|repouss|retard|devanc|avanc|decal|deplac)/;
const OWN = /^(?:my|mon|ma|mes)\b|\b(?:with|avec|chez) /;

/** The words of a « not »: « the window is in the kitchen, not in the bedroom ». */
const NOT_THIS = /,? (?:and |et )?(?:not|pas|plutot que|instead of|au lieu d[e'])(?: (?:in|on|at|for|the|an?|dans|sur|pour|de|du|des|la|le|les|une?|l'))* ?([\p{L}\d][\p{L}\d'-]*)[\s.!]*$/u;

/** Whether what is moved, raised or cut is something that the text speaks of. */
function speaksOf(order: string, handled: string, about: Set<string>): boolean {
  const known = (word: string): boolean => about.has(word);
  if (MY_DAY.test(order) && OWN.test(handled)) return keywords(handled.replace(/ (?:to|for|until|by|a|au|pour|jusqu|d'une?|de)\b.*$/, "")).every(known);
  return keywords(handled.replace(/ (?:to|into|in|at|on|for|from|between|with|before|after|dans|en|a|au|pour|sur|avec|avant|apres)\b.*$/, "")).some(known);
}

/** Whether the request changes the open letter or email, beyond doubt. `open` is its text. */
export function changesWording(request: string, open: string): boolean {
  const known = ` ${fold(open).replace(/[^\p{L}\d]+/gu, " ")} `;
  const about = new Set(keywords(open));
  const sentences = sentencesOf(request);
  // « Is it a problem? The meeting is on March 12. »: an answer is waited for.
  const asks = sentences.some((one) => sentence(one) === "question" && !TO_READER.test(one.replace(PLEASE, "")));
  const facts = asks ? [] : sentences.map((one) => one.replace(OOPS, "")).filter((one) => /\d|\b(?:noon|midnight|midi|minuit)\b/.test(one) && ["order", "fact"].includes(sentence(one)) && !NOT_OF_IT.test(one.replace(PLEASE, "")));
  return saysOtherwise(open, facts.join("\n")) || sentences.some((one) => {
    const said = sentence(one);
    const bare = one.replace(PLEASE, "");
    // « Tell her », « thank her »: read as a question or as thanks, but they are about what she will read.
    if (said !== "order" && (said !== "fact" || asks) && !((said === "question" || said === "talk") && TO_READER.test(bare))) return false;
    const [first = "", ...more] = bare.split(/, /).map((part) => part.trim());
    const [, handled] = HANDLES.exec(first) ?? [];
    if (handled && !ELSEWHERE.test(one) && (OF_THE_TEXT.test(handled) || speaksOf(first, handled, about))) return true;
    if (ORDER.test(first) || SHOULD_SAY.test(first) || TOO.test(first)) return true;
    if (/\d/.test(one) && NO_LONGER.test(one) && keywords(one).some((word) => about.has(word))) return true;
    if (more.some((part) => (ORDER.test(part) || HANDLES.test(part)) && POINTS_AT_IT.test(part))) return true;
    const wrong = NOT_THIS.exec(one)?.[1];
    return wrong !== undefined && known.includes(` ${wrong} `);
  });
}
