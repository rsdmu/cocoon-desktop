import { fold } from "../language.js";
import { NEW, OLD, olderSaid } from "./said.js";

/** What is known of a version before its words are compared. */
export interface Named {
  /** The name of its file, or the title of the document. */
  name: string;
  /** It is the document on the left. */
  open: boolean;
}

/** What told which one is the older: the person, the names of the files, or nothing but the order they came in. */
export type Why = "said" | "name" | "open" | "added";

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
  // « New York lease » and « Boston lease » are two names; « lease » and « new lease » are one.
  const apart = (name: string): string => name.replace(new RegExp(String.raw`(?<![a-z])(?:${NEW}|${OLD})(?![a-z])`, "g"), " ").replace(/[^a-z0-9]+/g, " ").trim();
  if (age(a) !== age(b) && apart(a) === apart(b)) return sooner(age(a), age(b));
  // « Contract » and « contract v2 »: the one without a number came first.
  if ((va === null) !== (vb === null)) return va === null ? 0 : 1;
  // « Lease 1 » and « lease 2 »: the same name, and a number at its end.
  const [na, nb] = [a, b].map((name) => /^(.*?)[ ._-]*(\d{1,3})\s*$/.exec(name));
  return na && nb && na[1] === nb[1] ? sooner(Number(na[2]), Number(nb[2])) : null;
}

/** The index of the older one, and what told it. */
export function olderOf(request: string, names: readonly [Named, Named]): { older: 0 | 1; why: Why } {
  const said = olderSaid(request, [names[0].name, names[1].name]);
  if (said !== null) return { older: said, why: "said" };
  const named = fromNames(names);
  if (named !== null) return { older: named, why: "name" };
  if (names[0].open !== names[1].open) return { older: names[0].open ? 0 : 1, why: "open" };
  return { older: 0, why: "added" };
}
