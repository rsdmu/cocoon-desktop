import type { Computed, Fact, Passage, Place } from "../types.js";
import { result } from "./compute.js";
import { fold } from "./text.js";

/** « Salle de 75 places. 20 réservations en ligne et 18 à la porte. »: a whole and its parts in plain text. */

const PLACES = /^(?:seats?|places?|spots?|spaces?|sieges?|tickets?|billets?|rooms?|chambres?)\b/;
const TAKEN = /\b(?:reserv\w*|book(?:ed|ings?)|sold|taken|vendu\w*|occup\w*|inscrits?|inscriptions?|registered)\b/;
/** One number may hold another, or be undone by it: then nothing is added. */
const UNSURE = /\b(?:including|includes?|of which|of the|among|total|cancel\w*|remain\w*|left|available|not|no|dont|parmi|compris|sur les|annul\w*|rest\w*|disponibles?|libres?|pas|aucune?|per|each|par|chaque)\b/;
const ASKS_TOTAL = /\b(?:total|how many|combien|sum|somme|en tout|altogether)\b/;
const ASKS_LEFT = /\b(?:left|remain\w*|available|free|rest\w*|disponibles?|libres?)\b/;

export function prose(question: string, passages: Passage[], ledger: ReadonlyMap<string, Fact[]>): Computed[] {
  const plain = fold(question);
  if (!ASKS_TOTAL.test(plain) && !ASKS_LEFT.test(plain)) return [];
  const numbers = passages.flatMap((p) => (ledger.get(p.id) ?? []).filter((f) => f.kind === "number").map((fact) => ({ fact, place: p.place })));
  const whole = numbers.filter(({ fact }) => PLACES.test(fact.label ?? "") && !TAKEN.test(fold(fact.sentence)));
  const parts = numbers.filter((n) => !whole.includes(n));
  // Every number must have its part to play, all in one sentence, or code keeps quiet.
  if (whole.length !== 1 || !parts.length || new Set(parts.map((p) => p.fact.sentence)).size > 1) return [];
  const said = fold(parts[0]!.fact.sentence);
  const all = whole[0]!.fact.value?.n ?? 0;
  const values = parts.map((p) => p.fact.value?.n ?? 0);
  const taken = values.reduce((a, b) => a + b, 0);
  if (!TAKEN.test(said) || UNSURE.test(said) || taken > all || ![all, ...values].every(Number.isInteger)) return [];
  const places: Place[] = [...parts, whole[0]!].map((n) => n.place);
  const out: Computed[] = [];
  const sum = `${values.join(" + ")} = ${taken}`;
  if (values.length > 1) out.push(result({ en: `Reserved or sold, total: ${taken}`, fr: `Réservé ou vendu, total\u00a0: ${taken}` }, sum, places, []));
  if (ASKS_LEFT.test(plain)) out.push(result({ en: `Still available: ${all - taken}`, fr: `Encore disponible\u00a0: ${all - taken}` }, `${all} − ${taken} = ${all - taken}`, places, []));
  return out;
}
