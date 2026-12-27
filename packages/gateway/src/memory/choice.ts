import { fold, keywords, stem, words } from "../engine/language.js";

/** Which lines serve a request, by code: on how to write, for each text that is written; a fact, when the request speaks of it. */

const TEXTS = /\b(?:e-?mails?|letters?|messages?|texts?|reports?|notes?|repl(?:y|ies)|answers?|sentences?|paragraphs?|lists?|bullets?(?: points?)?|headings?|titles?|subjects?|greetings?|closings?|signatures?|sign|tone|emojis?|exclamation (?:marks?|points?)|abbreviations?|jargon|spelling|wording|words?|courriels?|lettres?|textes?|rapports?|reponses?|phrases?|paragraphes?|listes?|puces|titres?|objets?|salutations?|signe[rz]?|ton|points? d'exclamation|abreviations?|orthographe|mots?|tu|vous|tutoie\w*|vouvoie\w*|tutoiement|vouvoiement)\b/;
const HOW = /^(?:(?:please )?(?:always|never|no|don't|do not|keep|use|write|avoid|put|start|begin|end|sign|say|make|be|give|leave|prefer|toujours|jamais|pas de|ne |garde[rz]?|utilise[rz]?|emploie|employez|ecri[st]|ecrivez|evite[rz]?|mets|mettez|commence[rz]?|termine[rz]?|fini[rst]\w*|signe[rz]?|dis|dites|sois|soyez|fais|faites|tutoie|tutoyez|vouvoie|vouvoyez)\b|(?:i|we|je|j'|on|nous) ?(?:always|never|usually|like|love|prefer|want|hate|don't|do not|dislike|use|write|sign|say|toujours|aime\w*|prefere\w*|veux|voulons|deteste\w*|n'aime\w*|ne|n'|utilis\w+|ecri\w+|signe\w*|dis\w*|tutoie\w*|vouvoie\w*)\b)|\b(?:short|long|brief|formal|informal|warm|friendly|simple|plain|polite|one page|two pages|at most|maximum|court\w*|bref\w*|longs?|longues?|formel\w*|chaleureu\w*|poli\w*|une page|deux pages|au plus)\b/;
/** « My email is … », « the letter to the city was sent in May »: a fact, though it names a text. */
const STATES = /^(?:my|our|the|mon|ma|mes|notre|nos|le|la|les|l')\s?.{1,60}? (?:is|was|were|has|had|costs?|est|etait|a|ont|coute\w*) /;

export function isOnWriting(line: string): boolean {
  const said = fold(line).trim();
  // « Always "client" »: a word to use.
  return (TEXTS.test(said) || /[«“"]/.test(line)) && HOW.test(said) && !(STATES.test(said) && !/\b(?:are|sont|should|must|doivent|doit)\b/.test(said));
}

/** Words of the work, and of any day: that both hold them says nothing. */
const OF_THE_WORK = new Set("write draft make send give tell ask need want help please reply answer create prepare thank thanks propose suggest explain short shorter long longer good better best email emails letter message text report note word page new today tomorrow week month year day time thing people person french english know like work ecris ecrire redige fais faire envoie envoyer donne dis demande besoin aide repondre reponse prepare merci propose explique court courte long bon bonne courriel lettre message texte rapport mot page nouveau nouvelle aujourd hui demain semaine mois annee jour heure temps chose gens personne francais anglais savoir aime travail".split(" ").map(stem));
/** Of someone: each person has one, so that « address » alone does not say whose. */
const OF_SOMEONE = new Set("address phone telephone cell number birthday birth age name code job salary price size hours adresse numero cellulaire fete anniversaire naissance nom emploi salaire prix taille heures horaire".split(" ").map(stem));

/** Said in other words, or in the other language: what is asked, and what the line says. */
const SAME: ReadonlyArray<readonly [RegExp, RegExp?]> = [
  [/\b(?:meet(?: with| up)?|meeting time|appointments?|available|availab\w+|schedule|when can|find a (?:time|date|day)|(?:a|some|which|what) (?:times?|dates?|days?)|call me|visit|rendez-vous|se rencontrer|rencontrer|disponib\w*|horaire|(?:une?|quelle?s?) (?:dates?|heures?|journees?|moments?|jours?)|me rappeler|visite)\b/,
    /\b(?:(?:i|we) (?:only |usually )?(?:work|am|are|do not work|don't work|start|finish)|(?:available|free|busy|closed|open|off|away)|je (?:ne )?(?:travaille|suis|commence|finis)|(?:nous|on) (?:travaill\w+|sommes|est)|disponible|libre|occupee?|ferme|ouvert\w*|absente?|conge)\b.*\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|mornings?|afternoons?|evenings?|weekends?|nights?|\d{1,2} ?(?:h|am|pm|a\.m|p\.m|o'clock)|noon|lundis?|mardis?|mercredis?|jeudis?|vendredis?|samedis?|dimanches?|matins?|apres-midis?|soirs?|fins? de semaine|midi)\b/],
  [/\b(?:recipes?|menus?|meals?|dinner|lunch|supper|breakfast|snacks?|cook\w*|bak\w+|restaurants?|cater\w*|groceries|recettes?|repas|souper|diner|dejeuner|collations?|cuisin\w*|epicerie|traiteur)\b/, /\b(?:vegetarian|vegan|allerg\w*|gluten|lactose|dairy|halal|kosher|nuts?|peanuts?|(?:don't|do not|doesn't|never) eat|diet|vegetarien\w*|vegane?|vegetalien\w*|casher|noix|arachides?|(?:ne |n')?mange\w* (?:pas|jamais)|regime)\b/],
  [/\b(?:landlord|proprietaire|locateur)\b/], [/\b(?:tenants?|locataires?)\b/], [/\b(?:doctor|physician|medecin|docteure?)\b/], [/\b(?:dentist|dentiste)\b/], [/\b(?:school|ecole)\b/], [/\b(?:daycare|garderie|cpe)\b/],
  [/\b(?:boss|manager|supervisor|patronn?e?|gestionnaire|superviseure?)\b/], [/\b(?:colleagues?|coworkers?|collegues?)\b/], [/\b(?:team|equipe)\b/], [/\b(?:neighbou?rs?|voisine?s?)\b/], [/\b(?:clients?|customers?)\b/],
  [/\b(?:sons?|fils)\b/], [/\b(?:daughters?|filles?)\b/], [/\b(?:children|child|kids?|enfants?)\b/], [/\b(?:wife|husband|spouse|partner|femme|mari|conjointe?|epou(?:x|se))\b/], [/\b(?:mother|mom|mum|mere|maman)\b/], [/\b(?:father|dad|pere|papa)\b/], [/\b(?:sister|soeur)\b/], [/\b(?:brother|frere)\b/],
  [/\b(?:cars?|voitures?|autos?)\b/], [/\b(?:dogs?|chiens?|chiennes?)\b/], [/\b(?:cats?|chats?|chattes?)\b/], [/\b(?:house|home|maison)\b/], [/\b(?:apartment|flat|appartement|logement)\b/], [/\b(?:office|bureau)\b/], [/\b(?:garden|jardin)\b/], [/\b(?:parking|stationnement)\b/], [/\b(?:rent|loyer)\b/], [/\b(?:deposit|depot)\b/], [/\b(?:lease|bail)\b/], [/\b(?:meetings?|reunions?)\b/],
];

/** What a text speaks of: its own words, and the number of what is said in other words. */
function topicsOf(text: string, asked: boolean): Set<string> {
  const said = fold(text);
  const own = keywords(text).filter((word) => !OF_THE_WORK.has(word));
  return new Set([...own, ...SAME.flatMap(([asks, says], i) => ((asked ? asks : (says ?? asks)).test(said) ? [`=${i}`] : []))]);
}

const MINE = /\b(?:my|our|me|i|mine|us|we|mon|ma|mes|moi|je|j'|notre|nos|nous)\b/;
/** « Luc's address is 5 Elm Street », when the request says « my address »: it is Luc's, and stays out. */
function isAnothers(line: string, asked: ReadonlySet<string>, request: string): boolean {
  const said = fold(line);
  const about = said.split(/ (?:is|are|was|est|sont|etait) |[:=]/)[0]!;
  const whose = keywords(about).filter((word) => !OF_SOMEONE.has(word));
  return whose.length ? whose.some((word) => !asked.has(word)) : MINE.test(said) && !MINE.test(fold(request));
}

/** Of the best one: a line far behind it is there by a word in common. */
const NEAR = 0.5;

/** The facts that a request speaks of, the closest first. */
export function factsFor(request: string, lines: readonly string[]): string[] {
  const asked = topicsOf(request, true);
  if (!asked.size) return [];
  const topics = lines.map((line) => topicsOf(line, false));
  const often = new Map<string, number>();
  for (const topic of asked) often.set(topic, topics.filter((one) => one.has(topic)).length);
  const scored = lines.flatMap((line, i) => {
    const common = [...topics[i]!].filter((topic) => asked.has(topic));
    if (!common.length || (common.every((topic) => OF_SOMEONE.has(topic)) && isAnothers(line, asked, request))) return [];
    // A word that many lines hold says less.
    return [{ line, i, score: common.reduce((sum, topic) => sum + Math.log(1 + lines.length / often.get(topic)!), 0) }];
  });
  const best = Math.max(0, ...scored.map(({ score }) => score));
  return scored.filter(({ score }) => score >= NEAR * best).sort((a, b) => b.score - a.score || a.i - b.i).map(({ line }) => line);
}

const DAYS = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b|\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?\b/g;
const FIGURES = /\d+(?:[.,:]\d+)*/g;
const isName = (word: string, i: number): boolean => i > 0 && /^\p{Lu}\p{L}{2,}/u.test(word);
/** The figures, the days and the names of a text: what can be known again in another. */
function marksOf(line: string): string[] {
  const names = (line.match(/[\p{L}\d'’.-]+/gu) ?? []).filter(isName).flatMap((word) => words(word)).filter((word) => word.length > 2);
  return [...new Set([...(line.match(FIGURES) ?? []), ...(fold(line).match(DAYS) ?? []).map((day) => day.replace(/s$/, "")), ...names.map((name) => name.replace(/(day)s$/, "$1"))])];
}

const parts = (text: string): Set<string> => new Set([...(text.match(FIGURES) ?? []), ...words(text).flatMap((word) => [word, word.replace(/s$/, "")])]);
/** The lines whose figure or name stands in what was written, and nowhere in what was given: code cannot know more. */
export function standingIn(lines: readonly string[], written: string, given: string): string[] {
  const [there, known] = [parts(written), parts(given)];
  return lines.filter((line) => !isOnWriting(line) && marksOf(line).some((mark) => there.has(mark) && !known.has(mark)));
}

/** One may have several: another name is then another person, and both lines stay. */
const SEVERAL = /\b(?:daughters?|sons?|child|children|kids?|friends?|colleagues?|coworkers?|neighbou?rs?|clients?|customers?|brothers?|sisters?|cousins?|aunts?|uncles?|cats?|dogs?|filles?|fils|enfants?|amie?s?|collegues?|voisine?s?|cliente?s?|freres?|soeurs?|cousine?s?|tantes?|oncles?|chatte?s?|chats?|chiens?|chiennes?)\b/;
const namesOf = (marks: string[]): string => marks.filter((mark) => /^\p{L}/u.test(mark) && !new RegExp(DAYS.source).test(mark)).join(" ");

/** « The office closes at 4 pm », after « The office closes at 5 pm »: the same thing with another figure, day or name. */
export function saysAgain(now: string, before: string): "same" | "other" | null {
  if (words(now).join(" ") === words(before).join(" ")) return "same";
  const [mine, theirs] = [marksOf(now), marksOf(before)];
  if (SEVERAL.test(fold(now)) && namesOf(mine) !== namesOf(theirs)) return null;
  const without = (line: string, marks: string[]): string => words(line).filter((word) => !marks.some((mark) => words(mark).includes(word) || word === `${mark}s`) && !/^(?:am|pm|h|mr|mrs|ms|m|mme|now|maintenant)$/.test(word)).join(" ");
  const rest = without(now, mine);
  return mine.length && theirs.length && rest.split(" ").length >= 2 && rest === without(before, theirs) ? "other" : null;
}
