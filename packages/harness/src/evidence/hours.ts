/**
 * Hours written with a full stop, « The gate opens at 8.20 », are not told by their form from « the dollar closed at 1.36
 * on Friday ». Said wrongly, an hour makes a right figure false: it takes somebody who arrives, or something that opens.
 * In doubt it is no hour, and the figure stays as it was written.
 */

const DOTTED = /(?<![\d.,$€£:])([01]?\d|2[0-3])\.([0-5]\d)(?![\d.,]*\d)(?!\s*(?:[%$€£°]|(?:percent|per cent|million|billion|thousand|km|kg|m|cm|mm|g|mg|l|ml|lb|oz|points?|times|met(?:er|re)s?|lit(?:er|re)s?|degrees?|dollars?|cents?|euros?|pounds?|hours?|minutes?|seconds?|an?|per|each|apiece|or (?:more|less|higher|lower))\b))/gi;

const DAY = "(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weekdays?|weekends?|today|tomorrow|tonight|(?:january|february|march|april|may|june|july|august|september|october|november|december) \\d{1,2}|\\d{1,2} (?:january|february|march|april|may|june|july|august|september|october|november|december))";
const PREP = "(?:at|from|until|till|before|after|by|between|around|about)";
/** What opens, begins and ends at an hour. Neither a market nor a bank: they close at a price too. */
const WHAT =
  "(?:gates?|doors?|bells?|schools?|daycare|class(?:es)?|lessons?|courses?|clinic|office|library|shops?|stores?|bakery|pool|rink|gym|hall|museum|restaurant|cafe|café|church|cent(?:re|er)|kitchen|desk|reception|park|garden|club|breakfast|lunch|dinner|supper|brunch|snacks?|coffee|meetings?|assembly|sessions?|workshops?|practices?|rehearsals?|training|game|match|show|concert|film|movie|play|party|picnic|ceremony|wedding|funeral|service|mass|tours?|visits?|visiting|appointments?|interviews?|exams?|tests?|shifts?|evening|bus(?:es)?|trains?|ferry|ferries|flights?|shuttles?|coach(?:es)?|pick-?up|drop-?off|check-?in|check-?out|registration|curfew|sunset|sunrise|opening hours|hours)";
const WHO = "(?:we|they|you|i|it|she|he|everyone|everybody|children|kids|pupils|students|parents|guests|visitors|volunteers|members|staff|teachers|players|people|groups?|teams?|crew)";
const AUX = "(?:(?:will|must|can|should|may|is|are|was|were|be|has|have|to|now|also|always|usually|normally|only|please|all|then) )*";
const AT_WORK = "(?:re)?(?:opens?|opened|closes?|closed|starts?|started|begins?|began|ends?|ended|finish(?:es|ed)?|runs?|resumes?|open|closed|held|served|offered|planned|scheduled|due|back|ready)";
const COMES = "(?:arrives?|arrived|arriving|leaves?|leaving|departs?|departing|meets?|meeting|met|gathers?|gathering|be (?:here|there|back|ready|in|on site|on time)|come(?= (?:at|by|before|after)\\b))";
/** Said of the figure, in its clause: a price, a measure, a number of version, or something that goes up and down. */
const OF_A_MEASURE =
  /[$£€%]|\b(?:dollars?|euros?|pounds?|cents?|loonie|bitcoin|currency|exchange|shares?|stocks?|markets?|index|bonds?|funds?|gas|fuel|oil|gold|costs?|prices?|priced|pays?|paid|fees?|fares?|fines?|tolls?|rents?|sells?|sold|bids?|bets?|odds|worth|rates?|ratios?|averages?|grades?|gpa|scores?|scored|marks?|judges?|points?|levels?|ph|temperatures?|pressure|magnitude|depth|heights?|river|water|tide|weights?|doses?|versions?|releases?|sections?|chapters?|articles?|paragraphs?|clauses?|pages?|figures?|tables?|steps?|items?|files?|went|rose|risen|fell|fallen|grew|climbed|dropped|jumped|slipped|improved|increased|decreased|moved|peaked)\b/;

const ends = (source: string): RegExp => new RegExp(`(?:^|[^a-z-])${source}\\s$`);
const HOUR_AFTER = [
  // « Every morning before 10.30 ».
  ends(`(?:every|each) (?:day|morning|afternoon|evening|night|weekday|weekend|${DAY}) ${PREP}`),
  // « A coach will leave from the car park at 6.45 », « please arrive by 9.15 ».
  ends(`${COMES}(?: [^,;:]{1,40})? ${PREP}`),
  // « Doors at 7.45 », « lunch from 12.15 »: and nothing before.
  new RegExp(`^\\s*(?:(?:the|our|a|and) )?${WHAT}(?: ${DAY})? ${PREP}\\s$`),
  // « The gate opens at 8.20 », « the evening for parents is on September 16 at 6.30 ».
  ends(`${WHAT}(?: (?:for|of) [a-z]+)? ${AUX}${AT_WORK}(?: [^,;:]{1,40})? ${PREP}`),
  // « We open from 7.30 »: what « they closed at » may be anything.
  ends(`${WHO}(?: who)? ${AUX}(?:re)?(?:open|close|start|begin|end|finish)(?: [^,;:]{1,40})? ${PREP}`),
  ends(`${WHAT}(?: (?:for|of) [a-z]+)? (?:is|are|was|were|will be)(?: (?:on )?${DAY})? ${PREP}`),
];
/** « 7.45 in the morning », and not « 7.10 in the morning sample ». */
const PART_OF_DAY = /^\s*(?:[ap]\.?m\b|o['’]clock|(?:in the (?:morning|afternoon|evening)|at night|sharp|daily|(?:every|each) (?:day|morning|afternoon|evening|night|weekday)|(?:that|this|tomorrow) (?:morning|afternoon|evening))(?=\s*(?:$|[.,;:!?)]|(?:and|or|until|to|for|from|on|at|with|because|so|but)\b)))/;
/** « 7.30 to 6.30 on Monday to Thursday and from 7.30 », « 8.20 and closes at 15.45 »: it goes on with the hour before. */
const GOES_ON = new RegExp(`^\\s*(?:(?:on )?${DAY}(?: (?:to|and|through|until) ${DAY})?\\s*)?(?:(?:and|or|to|until|till|then|[,–-])\\s*){1,2}(?:(?:it|they|we)\\s+)?(?:${AT_WORK}\\s+)?(?:again\\s+)?(?:(?:at|from|until|till|by|between|to|and)\\s*)?$`);

export interface DottedHour { hour: string; minute: string; index: number; raw: string }

let last: { text: string; found: DottedHour[] } = { text: "", found: [] };
/** The hours that an English text writes with a full stop. Asked for each figure of a text, it is read once. */
export function dottedHours(text: string): DottedHour[] {
  if (last.text !== text) last = { text, found: readIn(text) };
  return last.found;
}

function readIn(text: string): DottedHour[] {
  const found: DottedHour[] = [];
  for (const m of text.matchAll(DOTTED)) {
    const before = text.slice(Math.max(0, m.index - 200), m.index).toLowerCase().split(/\n|[.!?](?=\s)/).at(-1)!;
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
    // « Tickets cost 4.50 and doors open at 7.30 »: each clause speaks for itself.
    const clause = before.split(/[,;:]\s|\s(?:and|but)\s(?!\d)/).at(-1)!;
    const previous = found.at(-1);
    const isNext = previous !== undefined && GOES_ON.test(text.slice(previous.index + previous.raw.length, m.index).toLowerCase());
    const isHour = isNext || (!OF_A_MEASURE.test(clause) && (HOUR_AFTER.some((way) => way.test(clause)) || (ends(PREP).test(clause) && PART_OF_DAY.test(after))));
    if (isHour) found.push({ hour: m[1]!, minute: m[2]!, index: m.index, raw: m[0] });
  }
  return found;
}

/** « La grille ouvre à 8.20 »: the hour was copied from the English text as it stood. A figure that is an hour here and a price there stays. */
export function hoursInFrench(french: string, sources: string[]): string {
  const hours = new Map<string, string>();
  const others = new Set<string>();
  for (const source of sources) {
    const at = new Set(dottedHours(source).map(({ index }) => index));
    for (const m of source.matchAll(DOTTED)) {
      if (at.has(m.index)) hours.set(m[0], `${Number(m[1])}\u00a0h${m[2] === "00" ? "" : `\u00a0${m[2]}`}`);
      else others.add(m[0]);
    }
  }
  return hours.size ? french.replace(DOTTED, (raw) => (others.has(raw) ? raw : hours.get(raw) ?? raw)) : french;
}
