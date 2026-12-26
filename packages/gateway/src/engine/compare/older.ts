import { fold } from "../language.js";

/** What is known of a version before its words are compared. */
export interface Named {
  /** The name of its file, or the title of the document. */
  name: string;
  /** It is the document on the left. */
  open: boolean;
}

/** What told which one is the older: the person, the names of the files, or nothing but the order they came in. */
export type Why = "said" | "name" | "open" | "added";

const OLD = String.raw`(?:old|older|oldest|original|previous|earlier|initial|first|before|ancien(?:ne)?|precedente?|originale|initiale?|premiere?|vieux|vieille|avant|d'origine)`;
const NEW = String.raw`(?:new|newer|newest|latest|recent|revised|updated|modified|amended|final|after|last|nouveau|nouvelle|nouvel|recente?|revisee?|modifiee?|corrigee?|finale?|derniere?|apres|a jour)`;
const THING = String.raw`(?:(?:version|file|one|contract|draft|copy|document|text|fichier|contrat|texte|copie|brouillon|celui|celle) )?`;
const IS = String.raw`(?:is|was|est|etait|=|:)`;

const bareName = (name: string): string => fold(name).replace(/\.[a-z0-9]{2,5}$/, "").replace(/[^a-z0-9']+/g, " ").trim();

/** « From A to B », « B is the new one », « A est l'ancienne version ». */
function fromWords(request: string, names: readonly [Named, Named]): 0 | 1 | null {
  const [first, second] = names.map(({ name }) => bareName(name));
  if (!first || !second || first === second) return null;
  let text = ` ${fold(request).replace(/\.(?:docx?|pdf|txt|md|eml|xlsx|pptx)\b/g, " ").replace(/[^a-z0-9'=:.;?!]+/g, " ")} `;
  // The longer name first: « lease 2 » holds « lease ».
  const marks = [{ name: first, mark: "@0" }, { name: second, mark: "@1" }].sort((x, y) => y.name.length - x.name.length);
  for (const { name, mark } of marks) text = text.split(` ${name}`).join(` ${mark}`);
  text = text
    .replace(/\b(?:the |le |la )?(?:first|premiere?)(?: (?:one|file|document|fichier))?(?= (?:is|was|est|etait)\b)/g, "@0")
    .replace(/\b(?:the |le |la )?(?:second|other|deuxieme|seconde?|autre)(?: (?:one|file|document|fichier))?(?= (?:is|was|est|etait)\b)/g, "@1");
  const older = (i: 0 | 1): boolean => {
    const [me, other] = [`@${i}(?!\\d)`, `@${1 - i}(?!\\d)`];
    return [
      `${me} ${IS} (?:[\\w']+ ){0,2}${OLD}\\b`,
      `\\b${OLD} ${THING}(?:${IS} )?${me}`,
      `${other} ${IS} (?:[\\w']+ ){0,2}${NEW}\\b`,
      `\\b${NEW} ${THING}(?:${IS} )?${other}`,
      `\\b(?:from|since|depuis|de) ${THING}${me}`,
      `${me} (?:to|vers|a) ${THING}${other}`,
    ].some((form) => new RegExp(form).test(text));
  };
  const [zero, one] = [older(0), older(1)];
  return zero === one ? null : zero ? 0 : 1;
}

/** « 2026-01-31 », « 20260131 », « 31-01-2026 », « 2026 », as one number that grows with time. */
function dateIn(name: string): number | null {
  const text = name.replace(/[^0-9]+/g, " ");
  const whole = /(?:^| )((?:19|20)\d\d) ?(0[1-9]|1[0-2]) ?(0[1-9]|[12]\d|3[01])(?= |$)/.exec(text);
  if (whole) return Number(whole[1]) * 10_000 + Number(whole[2]) * 100 + Number(whole[3]);
  const back = /(?:^| )(0[1-9]|[12]\d|3[01]) (0[1-9]|1[0-2]) ((?:19|20)\d\d)(?= |$)/.exec(text);
  if (back) return Number(back[3]) * 10_000 + Number(back[2]) * 100 + Number(back[1]);
  const year = [...text.matchAll(/(?:^| )((?:19|20)\d\d)(?= |$)/g)];
  return year.length === 1 ? Number(year[0]![1]) * 10_000 : null;
}

/** « v2 », « version 3.1 », « rev B » is not one; « (2) » is what a computer adds to a file it already has. */
function versionIn(name: string): number | null {
  const said = /(?:^|[^a-z])(?:v|ver|version|rev|revision|draft|brouillon)[ ._-]*(\d{1,3})(?:[._](\d{1,3}))?(?![0-9])/.exec(name) ?? /\((\d{1,2})\)()\s*$/.exec(name);
  return said ? Number(said[1]) * 1000 + Number(said[2] || 0) : null;
}

/** « Lease 2025 » and « Lease 2026 », « offer v1 » and « offer v2 », « contract » and « contract revised ». */
function fromNames(names: readonly [Named, Named]): 0 | 1 | null {
  const [a, b] = names.map(({ name }) => fold(name).replace(/\.[a-z0-9]{2,5}$/, "")) as [string, string];
  if (a === b) return null;
  const sooner = (x: number, y: number): 0 | 1 | null => (x === y ? null : x < y ? 0 : 1);
  const [va, vb] = [versionIn(a), versionIn(b)];
  if (va !== null && vb !== null && va !== vb) return sooner(va, vb);
  const [da, db] = [dateIn(a), dateIn(b)];
  if (da !== null && db !== null && da !== db) return sooner(da, db);
  const says = (name: string, word: string): boolean => new RegExp(String.raw`(?:^|[^a-z])${word}(?![a-z])`).test(name);
  const age = (name: string): number => Number(says(name, NEW)) - Number(says(name, OLD));
  if (age(a) !== age(b)) return sooner(age(a), age(b));
  // « Contract » and « contract v2 »: the one without a number came first.
  if ((va === null) !== (vb === null)) return va === null ? 0 : 1;
  // « Lease 1 » and « lease 2 »: the same name, and a number at its end.
  const [na, nb] = [a, b].map((name) => /^(.*?)[ ._-]*(\d{1,3})\s*$/.exec(name));
  return na && nb && na[1] === nb[1] ? sooner(Number(na[2]), Number(nb[2])) : null;
}

/** The index of the older one, and what told it. */
export function olderOf(request: string, names: readonly [Named, Named]): { older: 0 | 1; why: Why } {
  const said = fromWords(request, names);
  if (said !== null) return { older: said, why: "said" };
  const named = fromNames(names);
  if (named !== null) return { older: named, why: "name" };
  if (names[0].open !== names[1].open) return { older: names[0].open ? 0 : 1, why: "open" };
  return { older: 0, why: "added" };
}
