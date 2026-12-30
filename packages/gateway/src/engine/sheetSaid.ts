import { fold, stem, words } from "./language.js";
import { numbersIn } from "./sheets.js";

/** What the request says of a line by its name, against what the model typed there. */

/** « Lou 13, Ben 9 and Dev 5 », « cake: 101 $, drinks 87 dollars »: a name, its figure, and the end of the item. */
const PAIR = /([a-z][a-z'-]*)(?: ?[:=])? (?:\$ ?)?(\d+(?:[.,]\d+)?)(?: ?(?:\$|dollars?|hours?|heures?|h)(?![a-z]))?(?= ?(?:[,;\n]|\.(?!\d)|and\b|et\b|$))/g;
const FIGURE = /^[\s*$]*\d[\d\s\u00a0\u202f.,]*[\s*$]*$/;

/** « The last one ended up with the same as the first », « Then swap the first two »: what was said first is no longer what is wanted. */
const CHANGES = /\b(?:same|equal\w*|as (?:much|many|for)|like|match\w*|swap\w*|switch\w*|instead|then|now|but|except|chang\w*|correct\w*|meme|egal\w*|autant|comme|pareil\w*|echang\w*|invers\w*|plutot|puis|ensuite|maintenant|finalement|mais|sauf|corrig\w*)\b/;

/** The figure of each name that the request says once, and says nothing else of. */
function pairsIn(said: string): Map<string, number> {
  const times = new Map<string, number>();
  for (const word of words(said)) times.set(stem(word), (times.get(stem(word)) ?? 0) + 1);
  return new Map([...fold(said).matchAll(PAIR)].flatMap(([, name, figure]) => (times.get(stem(name!)) === 1 ? [[stem(name!), Number(figure!.replace(",", "."))] as const] : [])));
}

/** The one line that this name, or these words, are the label of. */
export function lineOf(labels: readonly string[], name: string): number {
  const found = labels.flatMap((label, r) => (r && words(label).some((word) => stem(word) === name) ? [r] : []));
  return found.length === 1 ? found[0]! : -1;
}

/**
 * « Lou 13, Ben 9, Mia 11 », and the table says 13, 9 and 13: a figure of the request in the place of another. It is put right
 * where the column holds the others, all but this one, and only when what stands there is the figure of another name.
 */
export function asSaid(grid: string[][], said: string): string[][] {
  const pairs = CHANGES.test(fold(said)) ? new Map<string, number>() : pairsIn(said);
  if (pairs.size < 3) return grid;
  const labels = grid.map((line) => line[0] ?? "");
  const lines = [...pairs].flatMap(([name, figure]) => { const r = lineOf(labels, name); return r < 0 ? [] : [{ r, figure }]; });
  const out = grid.map((line) => [...line]);
  for (let c = 1; c < grid[0]!.length; c += 1) {
    const typed = lines.flatMap(({ r, figure }) => (FIGURE.test(grid[r]![c] ?? "") ? [{ r, figure, is: numbersIn(grid[r]![c]!) }] : []));
    const off = typed.filter(({ figure, is }) => !is.has(figure));
    if (off.length !== 1 || typed.length < 3 || ![...pairs.values()].some((other) => off[0]!.is.has(other))) continue;
    out[off[0]!.r]![c] = String(off[0]!.figure);
  }
  return out;
}

const MORE_THAN = /([^.,;:!?\n]*?)(?<![\d.,])(\d+(?:[.,]\d+)?) ?(?:\$|dollars?)? (?:(?:less|more) than\b|de (?:moins|plus) qu(?:e\b|'))/g;
/**
 * « Lou pays 12 dollars less than the others »: 12 is what parts them, and what nobody pays. It leaves the line of Lou, in a table
 * of one figure a line; « Savings, 12 », « Raise, 3 » say what it is, and stay. The figure, and the words that say of whom.
 */
export function apartIn(said: string): (label: string, value: number) => boolean {
  const plain = fold(said);
  const elsewhere = numbersIn(plain.replace(MORE_THAN, " | "));
  const apart = [...plain.matchAll(MORE_THAN)].map(([, before, figure]) => ({ of: new Set(words(before!).map(stem)), figure: Number(figure!.replace(",", ".")) })).filter(({ figure }) => !elsewhere.has(figure));
  return (label, value) => apart.some(({ of, figure }) => figure === value && words(label).length > 0 && words(label).every((word) => of.has(stem(word))));
}
