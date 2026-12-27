import { fold } from "../language.js";

/** Provinces and states, by their code and their names: « QC », « Québec », « VT », « Vermont ». */

const PROVINCES = [
  ["qc", "quebec"], ["on", "ontario"], ["bc", "british columbia", "colombie-britannique"], ["ab", "alberta"], ["mb", "manitoba"], ["sk", "saskatchewan"],
  ["nb", "new brunswick", "nouveau-brunswick"], ["ns", "nova scotia", "nouvelle-ecosse"], ["pe", "prince edward island", "ile-du-prince-edouard"],
  ["nl", "newfoundland and labrador", "terre-neuve-et-labrador"], ["yt", "yukon"], ["nt", "northwest territories", "territoires du nord-ouest"], ["nu", "nunavut"],
];
const STATES = (
  "al alabama|ak alaska|az arizona|ar arkansas|ca california|co colorado|ct connecticut|de delaware|dc district of columbia|fl florida|ga georgia|hi hawaii|id idaho|il illinois|in indiana|ia iowa|ks kansas|ky kentucky|" +
  "la louisiana|me maine|md maryland|ma massachusetts|mi michigan|mn minnesota|ms mississippi|mo missouri|mt montana|ne nebraska|nv nevada|nh new hampshire|nj new jersey|nm new mexico|ny new york|nc north carolina|" +
  "nd north dakota|oh ohio|ok oklahoma|or oregon|pa pennsylvania|ri rhode island|sc south carolina|sd south dakota|tn tennessee|tx texas|ut utah|vt vermont|va virginia|wa washington|wv west virginia|wi wisconsin|wy wyoming|pr puerto rico"
).split("|").map((one) => [one.slice(0, 2), one.slice(3)]);

const evened = (text: string): string => fold(text).replace(/\s+/g, " ").trim();
/** « QC », « Québec », « QC - Québec »: one place, its code first. */
export function provinceOf(text: string): string[] | undefined {
  const said = evened(text).split(/ [-–] | ?[()] ?/).filter(Boolean);
  return [...PROVINCES, ...STATES].find((names) => said.length > 0 && said.every((one) => names.includes(one)));
}

const CANADA = /[a-z]\d[a-z][ -]?\d[a-z]\d/i;
const CODE = `${CANADA.source}|\\d{5}(?:-\\d{4})?`;
const WRITTEN = [...PROVINCES, ...STATES].flat().map((name) => name.replace(/e/g, "[eéè]").replace(/i/g, "[iîï]")).join("|");
/** « 12 Elm Street, Gatineau, QC J8X 1A1 », « …, Gatineau (Québec) J8X 1A1 », « 8 Pine Road, Albany, NY 12207 ». */
const LINE = new RegExp(`^(\\S.{2,80}?), (\\p{L}[\\p{L} .'’-]{1,40}?),? \\(?(${WRITTEN})\\)?,? (${CODE})$`, "iu");

export interface Place {
  address: string;
  city: string;
  province: string;
  "postal code": string;
}
/** The parts of an address that is written on one line. Null when it is not sure which is which. */
export function placeIn(value: string): Place | null {
  const [, address, city, province, code] = LINE.exec(value) ?? [];
  const known = province && provinceOf(province);
  // A province has a Canadian code, a state has five digits.
  if (!known || CANADA.test(code!) !== PROVINCES.includes(known)) return null;
  return { address: address!, city: city!, province, "postal code": code! };
}
/** « 8 Pine Road, Albany », « 8 Pine Road, Albany 12207 »: a town stands after the street, in a way that is not read. Not « 85, rue des Pins » nor « 8 Pine Road, apt. B ». */
export const holdsTown = (value: string): boolean => new RegExp(`\\p{L}{3}.*, (?!(?:apt|app|unit|suite|room|bureau|floor|etage|étage|porte)\\b)\\p{L}(?:[\\p{L} .'’-]{2,}|[\\p{L} .'’-]+[ ,]+(?:${CODE}))$`, "iu").test(value);
/** « J8X 1A1 », anywhere in an address; five digits may be the number of a house. */
export const postalIn = (value: string): string | undefined => new RegExp(`\\b${CANADA.source}\\b`, "i").exec(value)?.[0] ?? placeIn(value)?.["postal code"];

type Land = "us" | "ca" | "other" | "";
/** « Outside of the United States », « U.S. mailing address », « foreign address »: where an address has to be, or not. Null when a title says nothing of it. */
export function landAsked(title: string): { away: boolean; land: Land } | null {
  const said = evened(title.replace(/\bU\. ?S\.?(?: ?A\.?)?(?!\w)|\bUSA?\b/g, "United States"));
  const landOf = (words: string): Land => (/canad/.test(words) ? "ca" : "us");
  const out = /(?<!\b(?:if|si) )\b(?:outside(?: of)?|not in|hors|en dehors|a l'exterieur)(?: du| des| de)? ?(?:the )?(united states|etats-unis|canada)\b/.exec(said);
  if (out) return { away: true, land: landOf(out[1]!) };
  // Not « If you have a foreign address, also complete … ».
  if (/(?<!\b(?:if|si) (?:[a-z]+ ){0,3})\bforeign (?:(?:mailing|home|street|residential) )?(?:address|province|state|country|city|postal)|\b(?:adresse (?:a l'etranger|etrangere)|address (?:abroad|overseas)|overseas address)\b/.test(said)) return { away: true, land: "" };
  const inside = /\b(united states|canadian) (?:(?:mailing|home|physical|street|residential|residence|permanent) )?address\b|\b(?:address|residence|adresse)(?: \w+)? (?:in|within|au|aux) (?:the )?(united states|canada|etats-unis)\b|\badresse (canadienne|americaine)\b|\b(?:live|lived|living|reside|resided|residing|stay|stayed|habite\w*|reside\w*|vecu) (?:in|within|au|aux) (?:the )?(united states|canada|etats-unis)\b/.exec(said);
  return inside ? { away: false, land: landOf(inside.slice(1).find(Boolean)!) } : null;
}
/** The country of an address, by its country, its province or its code. Empty when it is not said, or said twice. */
export function landIn(parts: ReadonlyArray<{ key: string; value: string }>): Land {
  const of = ({ key, value }: { key: string; value: string }): Land => {
    if (key === "country") return /^canada$/.test(evened(value)) ? "ca" : /^(?:the )?(?:u\.? ?s\.?(?: ?a\.?)?|united states.*|(?:les )?etats-unis.*)$/.test(evened(value)) ? "us" : "other";
    const province = provinceOf(key === "province" ? value : (placeIn(value)?.province ?? ""));
    return province ? (PROVINCES.includes(province) ? "ca" : "us") : /address|postal/.test(key) && new RegExp(`\\b${CANADA.source}\\b`, "i").test(value) ? "ca" : "";
  };
  const said = new Set(parts.map(of).filter(Boolean));
  return said.size === 1 ? [...said][0]! : "";
}
export const isPostal = (value: string): boolean => new RegExp(`^(?:${CODE})$`, "i").test(value);
