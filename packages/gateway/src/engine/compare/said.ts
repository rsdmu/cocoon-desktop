import { fold } from "../language.js";

/** How people name two versions, in both languages, on text without accents nor capitals. Read word by word: no form of words can make it slow. */
export const OLD = String.raw`(?:old|older|oldest|original|previous|earlier|initial|first|before|anciens?|anciennes?|precedente?s?|originale|initiale?|premiere?|vieux|vieille|avant|d'origine)`;
export const NEW = String.raw`(?:new|newer|newest|latest|recent|revised|updated|modified|amended|final|after|last|nouveau|nouvelle|nouvel|recente?|revisee?|modifiee?|corrigee?|finale?|derniere?|apres|a jour)`;
const only = (forms: string): RegExp => new RegExp(`^(?:${forms})$`);
const AGE = only(`${OLD}|${NEW}`);
const MARK = /^@[01]$/;
const KIND = only("v\\d{1,2}|versions?|files?|forms?|questionnaires?|formulaires?|documents?|docs?|contracts?|leases?|letters?|drafts?|texts?|copy|copies|offers?|quotes?|agreements?|reports?|polic(?:y|ies)|proposals?|estimates?|pdfs?|bylaws|minutes|budgets?|resumes?|cvs?|recipes?|plans?|ones?|fichiers?|contrats?|baux|bail|lettres?|brouillons?|textes?|copies?|offres?|soumissions?|ententes?|rapports?|politiques?|propositions?|devis|reglements?|recettes?|celui|celle|ceux|celles|them|each|both|two|here|deux|eux|elles|ici");
const OTHER = only("other|second|signed|attached|sent|enclosed|autres?|deuxieme|seconde?|signee?s?|jointe?s?");
/** What stands between: « the », « of », « from … to ». Never « a »: « a lease and a contract » are not the two files. */
const SMALL = only("the|this|that|these|those|all|my|our|your|his|her|their|of|between|within|in|into|from|since|with|to|against|versus|vs|on|for|across|by|compared|and|or|same|ceux-ci|celles-ci|le|la|les|l'|ce|cet|cette|ces|mon|ma|mes|notre|nos|votre|vos|son|sa|ses|leurs?|entre|dans|depuis|de|des|du|d'|avec|sur|par|rapport|a|au|aux|contre|et|ou|ci|ci-jointe?s?|,|:|-");
const WORD = /^ ?((?:l|d)'(?!origine)|@[01](?!\d)|a jour\b|[a-z0-9']+(?:-[a-z]+)*|[,:-])/;

/** « Compare these »: alone at the end, it is the files. */
const POINTS = /^(?:these|those|ceux-ci|celles-ci)$/;

/** How far the text goes on naming the two files: « between the old version and the new one ». 0 when it does not. */
export function filesNamed(text: string): number {
  let [at, end] = [0, 0];
  for (let found = WORD.exec(text); found; found = WORD.exec(text.slice(at))) {
    const word = found[1]!;
    const names = MARK.test(word) || KIND.test(word) || OTHER.test(word) || AGE.test(word);
    if (!names && !SMALL.test(word)) break;
    at += found[0].length;
    if (names || (POINTS.test(word) && /^[ .?!]*$/.test(text.slice(at)))) end = at;
    // « A lease and a contract »: any lease. « Par rapport à l'ancien » is another « a ».
    if (word === "a" && KIND.test(WORD.exec(text.slice(at))?.[1] ?? "")) break;
  }
  return end;
}

const bareName = (name: string): string => fold(name).replace(/\.[a-z0-9]{2,5}$/, "").replace(/[^a-z0-9']+/g, " ").trim();

/** The request without accents nor capitals, and a mark in the place of each file it names, by its name or by the part that only it has. */
export function marked(request: string, names: readonly string[]): string {
  let text = ` ${fold(request).replace(/[’‘]/g, "'").replace(/\.(?:docx?|pdf|txt|md|eml|xlsx|pptx)\b/g, " ").replace(/[^a-z0-9'=:.,;?!-]+/g, " ")} `;
  const [first = "", second = ""] = names.map(bareName);
  if (first === second) return text.replace(/\s+/g, " ").trim();
  // The longer name first: « lease 2 » holds « lease ».
  const marks = [{ name: first, mark: "@0" }, { name: second, mark: "@1" }].sort((x, y) => y.name.length - x.name.length).filter(({ name }) => name);
  const put = (name: string, mark: string): void => {
    text = text.replace(new RegExp(`(?<![a-z0-9@])${name.replace(/[^a-z0-9]+/g, "[^a-z0-9]+")}(?![a-z0-9])`, "g"), mark);
  };
  for (const { name, mark } of marks) put(name, mark);
  // « 2025 is the new one », of « lease 2025 » and « lease 2026 ».
  const [mine, others] = [first.split(" "), second.split(" ")];
  for (const [own, other, mark] of [[mine, others, "@0"], [others, mine, "@1"]] as const) {
    for (const word of own) if (word.length > 1 && !other.includes(word) && !AGE.test(word) && !SMALL.test(word) && !KIND.test(word)) put(word, mark);
  }
  return text.replace(/\s+/g, " ").trim();
}

const IS = String.raw`(?:is|was|are|est|etait|=|:|qui est|that is|that's)`;
const FIRST = /\b(?:the |le |la )?(?:first|premiere?)(?: (?:one|file|document|fichier))?(?= (?:is|was|est|etait|qui est)\b)/g;
const SECOND = /\b(?:the |le |la |l')?(?:second|other|deuxieme|seconde?|autre)(?: (?:one|file|document|fichier|version))?(?= (?:is|was|est|etait|qui est)\b)/g;
const THING = String.raw`(?:(?:version|file|one|contract|draft|copy|document|text|fichier|contrat|texte|copie|brouillon|celui|celle) )?`;
const BEFORE = String.raw`(?:(?:the|une?|an?|le|la) |l')?(?:[\w']+ )?`;

/** Which one is the older, from the words of the request: « from A to B », « B is the new one », « l'autre est l'ancienne ». */
export function olderSaid(request: string, names: readonly [string, string]): 0 | 1 | null {
  const text = marked(request, names).replace(FIRST, "@0").replace(SECOND, "@1");
  const older = (i: 0 | 1): boolean => {
    const [me, other] = [`@${i}(?!\\d)`, `@${1 - i}(?!\\d)`];
    return [
      `${me},? ${IS} ${BEFORE}${OLD}\\b`,
      `\\b${OLD} ${THING}(?:${IS} )?${me}`,
      `${other},? ${IS} ${BEFORE}${NEW}\\b`,
      `\\b${NEW} ${THING}(?:${IS} )?${other}`,
      `\\b(?:from|since|depuis|de) ${THING}${me}`,
      `${me} (?:to|vers|a) ${THING}${other}`,
    ].some((form) => new RegExp(form).test(text));
  };
  const [zero, one] = [older(0), older(1)];
  return zero === one ? null : zero ? 0 : 1;
}

const ITS_AGE = new RegExp(`^,? ${IS} (?:${BEFORE})(?:${OLD}|${NEW}|@[01])(?: (?:version|file|one|contract|draft|copy|document|fichier|contrat|copie|brouillon))?(?![a-z0-9])`);
/** How far the text only says which one is the older: « The second one is the original. » 0 when it does not. */
export function ageTold(text: string): number {
  const start = /^(?:it's |it is |c'est )?/.exec(text)![0].length;
  const thing = filesNamed(text.slice(start));
  const rest = thing ? ITS_AGE.exec(text.slice(start + thing))?.[0].length ?? 0 : 0;
  return rest && start + thing + rest;
}
