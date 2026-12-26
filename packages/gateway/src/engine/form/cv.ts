import type { Citation } from "@cocoon/shared";
import { fold } from "../language.js";
import type { Fact } from "./facts.js";
import { POSTAL } from "./labels.js";

/** What the top of a CV says without a label: a name, an address, a phone, an email. */

const TITLES: readonly RegExp[] = [
  /^(?:(?:work|professional|relevant|other) )?experience$|^(?:employment|work)(?: history)?$|^experiences?(?: (?:professionnelles?|de travail|pertinentes?))?$|^emplois?$/,
  /^education(?: and training)?$|^(?:formation|etudes|scolarite)(?: (?:academique|scolaire|et diplomes))?$/,
  /^(?:(?:key|technical|computer) )?skills$|^competences?(?: (?:cles|techniques|informatiques))?$|^aptitudes$/,
  /^languages?$|^langues?(?: parlees)?$/,
  /^(?:profile|summary|professional summary|objective|about me)$|^(?:profil|sommaire|objectif)(?: professionnel)?$/,
  /^references?$|^volunteer(?:ing| work| experience)?$|^benevolat$|^interests$|^(?:loisirs|interets)$|^certifications?$|^awards$|^prix$/,
];
const kindOf = (line: string): number => TITLES.findIndex((form) => form.test(fold(line).replace(/&/g, "and").replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim()));
const OWN = /^(?:curriculum vitae|cv|resume|contact|coordonnees|personal (?:information|details)|renseignements personnels)\W*$/;
const TOP = 12;

const EMAIL = /(?<![\w.%+-])[\w.%+-]{1,64}@[a-z\d-]{1,63}(?:\.[a-z\d-]{1,63}){1,4}(?![\w-])/gi;
const PHONE = /(?<![\d-])(?:\+?1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]\d{4}(?![\d-])/g;
const PIECES = /\t+| {3,}|\s[|•·–—]\s/;
/** Two to four words that begin as names do. */
const NAME = /^\p{Lu}[\p{L}'’.-]{0,30}(?: (?:de |du |des |la |le |van |von |da |dos )?\p{Lu}[\p{L}'’.-]{0,30}){1,3}$/u;

/** `until`: the line where its first part starts; what stands above it is about the person. Null when the file is no CV. */
export function topOfCv(lines: ReadonlyArray<{ text: string; place: string }>, base: { sourcePath: string; fileName: string }): { facts: Fact[]; until: number } | null {
  const said = lines.filter(({ text }) => text.trim());
  const kinds = said.map(({ text }) => (text.length <= 60 ? kindOf(text) : -1));
  if (new Set(kinds.filter((kind) => kind >= 0)).size < 2) return null;
  const until = lines.indexOf(said[kinds.findIndex((kind) => kind >= 0)]!);
  const top = said.slice(0, Math.min(kinds.findIndex((kind) => kind >= 0), TOP)).filter(({ text }) => !OWN.test(fold(text).trim()));
  const fact = (key: string, value: string, line: { text: string; place: string }): Fact => {
    const source: Citation = { ...base, location: line.place, excerpt: line.text.replace(/\s+/g, " ").trim().slice(0, 280) };
    return { key, known: true, role: "", label: key, value, part: "", source };
  };
  const out: Fact[] = [];
  top.forEach((line, i) => {
    for (const [email] of line.text.matchAll(EMAIL)) out.push(fact("email", email, line));
    for (const [phone] of line.text.matchAll(PHONE)) out.push(fact("phone", phone, line));
    const piece = line.text.split(PIECES).map((one) => one.trim()).find((one) => POSTAL.test(one) && one.length <= 120 && !one.includes("@") && !one.includes(":"));
    if (!piece) return;
    const above = top[i - 1]?.text.trim() ?? "";
    if (/^\d/.test(piece)) out.push(fact("address", piece, line));
    else if (/^\d{1,6}\S* ?,? ?\p{L}/u.test(above) && above.length <= 80 && !above.includes("@")) out.push(fact("address", `${above.replace(/,$/, "")}, ${piece}`, line));
  });
  const [first, second] = top;
  const name = first?.text.split(PIECES)[0]!.trim().replace(/\s+/g, " ") ?? "";
  if (!first || !NAME.test(name)) return { facts: out, until };
  // « Office Manager » may stand first too: the email, the file or the line under it has to agree.
  const words = fold(name).split(/[^a-z]+/).filter((word) => word.length > 2);
  const seen = [base.fileName, ...out.filter(({ key }) => key === "email").map(({ value }) => value.split("@")[0]!)].map(fold);
  const near = !!second && out.some(({ source }) => source!.excerpt === second.text.replace(/\s+/g, " ").trim().slice(0, 280));
  return { facts: near || words.some((word) => seen.some((text) => text.includes(word))) ? [fact("name", name, first), ...out] : out, until };
}
