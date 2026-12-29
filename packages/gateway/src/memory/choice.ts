import { fold, formsOf, keywords, listOf, stem, words } from "../engine/language.js";
import { privateBeside } from "./private.js";
import { isOnWriting } from "./ways.js";

/** Which lines serve a request, by code: on how to write, for each text that is written; a fact, when the request speaks of it. */

/** Words of the work, and of any day: that both hold them says nothing. */
const OF_THE_WORK = listOf("write draft make send give tell ask need want help please reply answer create prepare thank thanks propose suggest explain short shorter long longer good better best email emails letter message text report note word page new today tomorrow week month year day time thing people person french english know like work ecris ecrire redige fais faire envoie envoyer donne dis demande besoin aide repondre reponse prepare merci propose explique court courte long bon bonne courriel lettre message texte rapport mot page nouveau nouvelle aujourd hui demain semaine mois annee jour heure temps chose gens personne francais anglais savoir aime travail");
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
export function topicsOf(text: string, asked: boolean, ...besides: ReadonlySet<string>[]): Set<string> {
  const said = fold(text);
  const own = keywords(text, OF_THE_WORK, ...besides);
  return new Set([...own, ...SAME.flatMap(([asks, says], i) => ((asked ? asks : (says ?? asks)).test(said) ? [`=${i}`] : []))]);
}

/** For each of these topics, whether a text speaks of it, once folded: a word, its plural, or what is said for it. */
export function subjectsOf(topics: ReadonlySet<string>): Array<(said: string) => boolean> {
  const own = [...topics].filter((topic) => !topic.startsWith("="));
  const others = [...topics].filter((topic) => topic.startsWith("=")).map((topic) => SAME[Number(topic.slice(1))]![0]);
  const word = (one: string): RegExp => new RegExp(`\\b(?:${formsOf(one).join("|")})\\b`);
  const isOf = (way: RegExp, one: string): boolean => formsOf(one).some((form) => way.test(form));
  return [
    ...others.map((way) => { const ways = [way, ...own.filter((one) => isOf(way, one)).map(word)]; return (said: string) => ways.some((one) => one.test(said)); }),
    ...own.filter((one) => !others.some((way) => isOf(way, one))).map((one) => { const way = word(one); return (said: string) => way.test(said); }),
  ];
}

const MINE = /\b(?:my|our|me|i|mine|us|we|mon|ma|mes|moi|je|j'|notre|nos|nous)\b/;
/** « Luc's address is 5 Elm Street », when the request says « my address »: it is Luc's, and stays out. */
function isAnothers(line: string, asked: ReadonlySet<string>, request: string): boolean {
  const said = fold(line);
  const about = said.split(/ (?:is|are|was|est|sont|etait) |[:=]/)[0]!;
  const whose = keywords(about).filter((word) => !OF_SOMEONE.has(word));
  return whose.length ? whose.some((word) => !asked.has(word)) : MINE.test(said) && !MINE.test(fold(request));
}

/** « My brother is depressed », for a letter to this brother: the request speaks of him, not of that. */
function isTooPrivate(line: string, common: readonly string[], request: string): boolean {
  const ways = common.filter((topic) => topic.startsWith("=")).map((topic) => SAME[Number(topic.slice(1))]!).map(([asks, says]) => says ?? asks);
  return privateBeside(line, request).some((thing) => !ways.some((way) => way.test(thing)));
}

/** Of the best one: a line far behind it is there by a word in common. */
const NEAR = 0.5;

/** The facts that a request speaks of, the closest first. `writes`: a text for someone else, and not an answer to the person. */
export function factsFor(request: string, lines: readonly string[], writes = false): string[] {
  const asked = topicsOf(request, true);
  if (!asked.size) return [];
  const topics = lines.map((line) => topicsOf(line, false));
  const often = new Map<string, number>();
  for (const topic of asked) often.set(topic, topics.filter((one) => one.has(topic)).length);
  const scored = lines.flatMap((line, i) => {
    const common = [...topics[i]!].filter((topic) => asked.has(topic));
    if (!common.length || (common.every((topic) => OF_SOMEONE.has(topic)) && isAnothers(line, asked, request)) || (writes && isTooPrivate(line, common, request))) return [];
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

/** « Room 5 holds 30 people »: the number is the name of the thing, and room 4 is another. */
const NUMBERED = /^(?:(?:the|our|my|in|on|at|for|la|le|les|notre|nos|mon|ma|mes|dans|au|a|pour|sur) |l')*((?:class|meeting )?room|(?:floor|apartment|apt|unit|suite|office|building|block|tower|door|gate|locker|lot|space|spot|table|bed|desk|bus|train|line|route|highway|exit|group|team|section|class|grade|level|phase|step|chapter|store|site|court|field|machine|printer|account|local|chambre|etage|appartement|logement|bureau|batiment|bloc|tour|porte|casier|place|lit|autobus|ligne|sortie|groupe|equipe|classe|niveau|etape|chapitre|magasin|terrain|imprimante|compte|salle)) (?:no\.? ?|number |numero |# ?)?(\d+)\b/;
/** « On Tuesdays », « Le mardi, … », « for 2026 »: what is true of a time says nothing of another. Not « The meeting is Tuesday at 3 », which moves. */
const TIMES = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days\b|(?<=^(?:on|every|each|le|chaque|tous les) )(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?)\b|(?<=\b(?:for|of|in|pour|de|en) )(?:19|20)\d\d\b/g;
/** « 8, rue du Pin »: with its small words, one place. */
const STREET = /\b\d+[a-z]?,? (?:rue|avenue|av\.|boulevard|boul\.|chemin|ch\.|place|rang|route|all[ée]e|c[ôo]te|mont[ée]e|impasse|ruelle|quai|croissant) [^.,;:]+/gi;

/** What stands before a name that the other line does not hold, when something else differs after it: « The dentist of », for « The dentist of Zoé is Dr Roy ». Null for « The club meets at Pine Hall », which moved. */
function beforeOtherName(line: string, theirs: readonly string[]): string | null {
  const said = [...line.matchAll(/[\p{L}\d'’.-]+/gu)].map(([one], i) => ({ i, one, day: new RegExp(DAYS.source).test(fold(one)), name: isName(one, i) }));
  const others = said.filter(({ one, name, day }) => (name || day || /\d/.test(one)) && !words(one).some((part) => theirs.includes(part) || theirs.includes(part.replace(/s$/, ""))));
  // « Pine Hall » is one name.
  const [first, second] = others.filter(({ i, name }) => !(name && others.some((one) => one.name && one.i === i - 1)));
  return first?.name && !first.day && second ? fold(line.slice(0, line.indexOf(first.one))) : null;
}
/** What comes next is what is said, and may change: « My landlord is … », « The meeting is with … », « My mother lives in … ». */
const TELLS = /\b(?:is|are|was|were|est|sont|etait|called|named|s'appelle|lives?|moved|habit\w+|demeur\w+|vit)\b|[:=]/;

/** Of another thing, or of another time: both stay. */
function isAside(now: string, before: string, mine: readonly string[], theirs: readonly string[]): boolean {
  const [one, other] = [now, before].map((line) => NUMBERED.exec(fold(line)));
  if (one && other && one[2] !== other[2]) return true;
  const said = beforeOtherName(now, theirs);
  if (said !== null && !TELLS.test(said)) return true;
  const [when, then] = [now, before].map((line) => (fold(line).match(TIMES) ?? []).map((time) => time.replace(/s$/, "")));
  const rest = (marks: readonly string[], times: string[]): string => marks.filter((mark) => !times.includes(fold(mark))).join(" ");
  return when!.length > 0 && then!.length > 0 && when!.join() !== then!.join() && rest(mine, when!) !== rest(theirs, then!);
}

/** « The office closes at 4 pm », after « The office closes at 5 pm »: the same thing with another figure, day or name. */
export function saysAgain(now: string, before: string): "same" | "other" | null {
  if (words(now).join(" ") === words(before).join(" ")) return "same";
  const [mine, theirs] = [marksOf(now), marksOf(before)];
  if ((SEVERAL.test(fold(now)) && namesOf(mine) !== namesOf(theirs)) || isAside(now, before, mine, theirs)) return null;
  const without = (line: string, marks: string[]): string => words(line.replace(STREET, " ")).filter((word) => !marks.some((mark) => words(mark).includes(word) || word === `${mark}s`) && !/^(?:am|pm|h|mr|mrs|ms|m|mme|now|maintenant)$/.test(word)).join(" ");
  const rest = without(now, mine);
  return mine.length && theirs.length && rest.split(" ").length >= 2 && rest === without(before, theirs) ? "other" : null;
}
