/** Hours written with a full stop, « The gate opens at 8.20 », are not told from « the average rose to 3.25 » by their form. */

const DOTTED = /(?<![\d.,$€£:])([01]?\d|2[0-3])\.([0-5]\d)(?![\d.,]*\d)(?!\s*(?:[%$€£°]|(?:percent|per cent|million|billion|thousand|km|kg|m|cm|mm|g|mg|l|ml|lb|oz|points?|times|met(?:er|re)s?|lit(?:er|re)s?|degrees?|dollars?|cents?|hours?|minutes?)\b))/gi;
/** What comes right before an hour. */
const BEFORE = /\b(?:at|from|to|until|till|before|after|by|between|and|around|about)\s+$/i;
/** In the same sentence, something that is done at an hour. */
const OF_A_DAY = /\b(?:mornings?|afternoons?|evenings?|noon|midnight|tonight|o['’]clock|opens?|opened|closes?|closed|starts?|begins?|arrive[sd]?|late|weekdays?|weekends?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|daily|every day|appointments?|breakfast|lunch|dinner|class(?:es)?|doors?|gates?)\b/i;

/** « Tea costs from 2.50 to 3.10 on Mondays »: said before the figure, in its sentence. */
const OF_A_PRICE = /[$£€]|\b(?:costs?|prices?|priced|pays?|paid|fees?|sells?|sold|worth|rates?|averages?|grades?|scores?|marks?)\b/i;

export interface DottedHour { hour: string; minute: string; index: number; raw: string }

let last: { text: string; found: DottedHour[] } = { text: "", found: [] };
/** The hours that an English text writes with a full stop. Asked for each figure of a text, it is read once. */
export function dottedHours(text: string): DottedHour[] {
  if (last.text !== text) last = { text, found: readIn(text) };
  return last.found;
}

function readIn(text: string): DottedHour[] {
  return [...text.matchAll(DOTTED)].flatMap((m) => {
    const line = text.slice(Math.max(0, text.lastIndexOf("\n", m.index)), m.index);
    const from = Math.max(0, line.length - 120);
    const around = line.slice(from) + text.slice(m.index, m.index + 60).split("\n")[0]!;
    const said = line.split(/[.!?]\s/).at(-1)!;
    return BEFORE.test(line) && OF_A_DAY.test(around) && !OF_A_PRICE.test(said) ? [{ hour: m[1]!, minute: m[2]!, index: m.index, raw: m[0] }] : [];
  });
}

/** « La grille ouvre à 8.20 »: the hour was copied from the English text as it stood. */
export function hoursInFrench(french: string, sources: string[]): string {
  const copied = new Map(sources.flatMap(dottedHours).map(({ raw, hour, minute }) => [raw, `${Number(hour)}\u00a0h${minute === "00" ? "" : `\u00a0${minute}`}`]));
  return copied.size ? french.replace(DOTTED, (raw) => copied.get(raw) ?? raw) : french;
}
