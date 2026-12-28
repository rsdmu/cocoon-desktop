import { applyDocOps, blockText, type Block, type LocaleCode } from "@cocoon/shared";
import { agrees, createEvidence, isExact, type Fact } from "@cocoon/harness";
import { plain } from "./intent.js";
import { withoutDot } from "./itself.js";
import { clip, fold, keywords, stem } from "./language.js";
import { replaceRange } from "./markdown.js";
import { misplaced } from "./places.js";
import type { Edit } from "./sheets.js";
import { SAY } from "./words.js";

/**
 * A model that makes a letter warmer may write March 8 for March 3, or leave the deposit out. Code compares the
 * figures, the dates and the names of before and after: what the request did not change is put back.
 */

/** A figure, a date or one word of a name, where it stands. `facts` are the ways to read it: « 9 h » has two. */
interface Said { kind: Fact["kind"]; raw: string; start: number; end: number; facts: Fact[] }

const TITLES = /^(?:mrs?|ms|dr|mme|mlle|madame|monsieur|the|and|les?|des?)$/;
const evidence = createEvidence();
const digits = (text: string): string[] => text.match(/\d+/g) ?? [];

/** `inWords`: « sixty » too. It says that 60 is still there; alone it is too common to be asked for. */
function read(text: string, inWords = false): Said[] {
  const found = new Map<number, Said>();
  for (const fact of evidence.facts(text, evidence.detect(text), "source")) {
    if (!fact.span) continue;
    const { start, end } = fact.span;
    if (fact.kind === "name") {
      for (const { 0: raw, index } of fact.raw.matchAll(/\p{Lu}[\p{L}-]{2,}/gu)) if (!TITLES.test(fold(raw))) found.set(start + index, { kind: "name", raw, start: start + index, end: start + index + raw.length, facts: [] });
    } else if (isExact(fact) && (inWords || /\d/.test(fact.raw) || !/^(?:number|quantity|money)$/.test(fact.kind))) {
      const other = found.get(start);
      if (other) other.facts.push(fact);
      else found.set(start, { kind: fact.kind, raw: fact.raw, start, end, facts: [fact] });
    }
  }
  return [...found.values()];
}

/** « at 2 » says no other hour than « 2 p.m. ». */
const loose = (a: Said, b: Said): boolean => (a.kind === "number" || b.kind === "number") && digits(a.raw).join() === digits(b.raw).join();
const same = (a: Said, b: Said): boolean =>
  a.kind === "name" || b.kind === "name" ? fold(a.raw) === fold(b.raw) : loose(a, b) || a.facts.some((x) => b.facts.some((y) => agrees(x, y) || agrees(y, x)));

/** « Tremblais » for « Tremblay »: one name, badly copied. */
function near(a: string, b: string): boolean {
  const [x, y] = [fold(a), fold(b)];
  let alike = 0;
  while (alike < x.length && x[alike] === y[alike]) alike += 1;
  return alike >= Math.max(3, x.length - 3) && Math.abs(x.length - y.length) <= 2;
}

/**
 * « From $80 to $120 » translated « de 120 $ à 80 $ »: the words beside a figure are in another language, so only the
 * order tells. A figure that stands twice is left out: which one it is, nobody knows.
 */
function turned(was: Said[], now: Said[]): Said[] {
  const placed = now.flatMap((one) => {
    const at = one.kind === "name" ? [] : was.flatMap((other, i) => (other.kind !== "name" && same(one, other) ? [i] : []));
    return at.length === 1 && now.filter((other) => same(one, other)).length === 1 ? [{ one, at: at[0]! }] : [];
  });
  return placed.filter(({ one, at }, i) => placed.some((other, k) => was[other.at]!.kind === was[at]!.kind && other.one !== one && k < i !== other.at < at)).map(({ one }) => one);
}

/** A new figure is worked out from the old one: « a week later », « raise the prices by 10 % ». */
const WORKS_OUT = /\b(?:by|each|every|all|both|double|half|twice|triple|later|earlier|after|before|back|forward|sooner|next|raise|increase|lower|reduce|percent|tax|round|convert|conver\w+|chaque|tou[ts]e?s?|moitie|plus tard|plus tot|augment\w*|baiss\w*|diminu\w*|redui\w*|hauss\w*|report\w*|repouss\w*|avanc\w*|devanc\w*|decal\w*|arrondi\w*|postpone|delay|reschedule|prochaine?|halve|bump|shift|push|doubl\w*|tripl\w*|retard\w*)\b|%/;
/** « Raise it by $5 »: what goes up is of the kind of what is added. */
const UP_OR_DOWN = /\b(?:raise|increase|lower|reduce|decrease|bump|augment\w*|hauss\w*|baiss\w*|diminu\w*|redui\w*)\b/;
const WHEN = /\b(?:dates?|days?|weeks?|months?|years?|hours?|minutes?|times?|deadline|meeting|appointment|jours?|semaines?|mois|heures?|delais?|echeance|reunion|rendez-vous|annees?)\b/;
const HOW_MUCH = /\b(?:prices?|costs?|fees?|rates?|amounts?|totals?|sums?|numbers?|figures?|currency|dollars?|euros?|rent|deposits?|salary|salaries|budgets?|discounts?|prix|couts?|tarifs?|montants?|sommes?|nombres?|chiffres?|devise|loyer|depots?|salaires?|rabais|acomptes?)\b/;
const ABOUT: Partial<Record<Fact["kind"], RegExp>> = { date: WHEN, time: WHEN, quantity: new RegExp(`${WHEN.source}|${HOW_MUCH.source}`), money: HOW_MUCH, percent: HOW_MUCH, number: HOW_MUCH, name: /\b(?:names?|noms?)\b/, phone: /\b(?:phone|numbers?|telephone|numeros?)\b/, email: /\b(?:address(?:es)?|adresses?|courriels?)\b/, url: /\b(?:links?|site|liens?)\b/ };
const TAKES_OUT = /\b(?:remove|delete|take (?:\w+ ){0,3}out|drop|leave (?:\w+ ){0,3}out|without|don't|do not|omit|scrap|get rid|enleve\w*|retire\w*|supprime\w*|ote[rz]?|efface\w*|sans|coupe[rz]?|pas de)\b/;
/** « In one sentence », « just the date and the place »: something has to go. */
const TO_A_SIZE = /\b(?:only|just|keep|(?:one|two|three|four|five|1|2|3|4|5|\d+|une?|deux|trois|quatre|cinq) (?:short |small )?(?:sentences?|lines?|words|paragraphs?|phrases?|lignes?|mots|paragraphes?)|half|summar\w+|essentials?|main points?|text message|sms|texto|seulement|juste|garde[rz]?|moitie|resume\w*|l'essentiel)\b/;
const SHORTER = /\b(?:short\w*|brief\w*|concise|condense|tighten|trim|cut|court\w*|raccourci\w*|abreg\w*|bref|breve|concis\w*|allege\w*)\b/;
/** « Change the last paragraph »: that one is for the person to give up. */
const A_PLACE = /\b(?:first|second|third|last|1st|2nd|3rd|opening|intro\w*|ending|premiere?|deuxieme|troisieme|derniere?|debut|fin)\b/;
const OF_FORM = new Set("please change make write put tell more less letter email mail message text line sentence paragraph word replace instead lettre courriel texte ligne phrase paragraphe mot mets fais rends remplace plutot plus moins".split(" ").map(stem));

export interface Asked { request: string; /** All that the model was given beside the text. */ given: string[]; shape: "insert" | "delete" | "whole" | "points"; translating: boolean; locale: LocaleCode }

export interface Kept { edits: Edit[]; notes: string[]; /** The blocks whose change was taken back. */ refused: string[] }

/** The changes that may be proposed, and what to say of the others. */
export function kept(blocks: Block[], edits: Edit[], { request, given, shape, translating, locale }: Asked): Kept {
  const asked = plain(request);
  const [wanted, known] = [read(request), given.flatMap((text) => read(text))];
  const old = new Map(blocks.map((block) => [block.id, { table: block.type === "table", text: blockText(block), said: read(blockText(block)) }]));
  const before = [...old.values()].flatMap(({ said }) => said);
  const inWords = [request, ...given, ...[...old.values()].map(({ text }) => text)].flatMap((text) => read(text, true)).filter(({ raw }) => !/\d/.test(raw));
  const words = new Set([request, ...given, ...[...old.values()].map(({ text }) => text)].flatMap((text) => fold(text).match(/[\p{L}-]+/gu) ?? []));
  const free = (kind: Fact["kind"]): boolean => (WORKS_OUT.test(asked) && (ABOUT[kind]?.test(asked) ?? false)) || (UP_OR_DOWN.test(asked) && wanted.some((one) => one.kind === kind));
  const freshOf = ({ op }: Edit): string => (op.op === "replace_block" || op.op === "insert_block" ? blockText(op.block) : op.op === "set_email" ? (op.subject ?? "") : "");
  const inRequest = (one: Said): boolean => digits(one.raw).length > 0 && digits(one.raw).every((n) => digits(request).includes(n));
  // « On May 14 instead », « on the 14th »: the day of the week is another one too.
  const isDay = (one: Said): boolean => /^date:day/.test(one.facts[0]?.key ?? "");
  const allDigits = new Set([request, ...given, ...[...old.values()].map(({ text }) => text)].flatMap(digits));
  const newDay = [...wanted, ...edits.flatMap((edit) => read(freshOf(edit))).filter((one) => inRequest(one) && !before.some((other) => same(one, other)))].some(({ kind }) => kind === "date");
  const isGiven = (one: Said): boolean => (one.kind === "name" ? words.has(fold(one.raw)) : [...before, ...wanted, ...known, ...inWords].some((other) => same(one, other)));
  const isKnown = (one: Said): boolean => isGiven(one) || (one.kind !== "name" && (free(one.kind) || (newDay && isDay(one))));
  const about = new Set(keywords(request).filter((word) => !OF_FORM.has(word)));
  const speaksOf = (text: string): boolean => (shape === "points" || shape === "delete" || TAKES_OUT.test(asked)) && (A_PLACE.test(asked) || keywords(text).some((word) => about.has(word)));

  const idOf = ({ op }: Edit): string | null => (op.op === "replace_block" || op.op === "delete_block" ? op.blockId : null);
  const textOf = (edit: Edit): string => old.get(idOf(edit) ?? "")?.text ?? "";
  const after = (now: Edit[]): string => {
    const gone = new Set(now.map(idOf));
    return [...blocks.filter(({ id }) => !gone.has(id)).map(blockText), ...now.filter(({ op }) => op.op !== "set_email").map(freshOf)].join("\n");
  };
  const lostFrom = (now: Edit[]) => {
    const text = after(now);
    const [left, all] = [read(text, true), new Set(fold(text).match(/[\p{L}-]+/gu) ?? [])];
    return (one: Said): boolean => (one.kind === "name" ? !all.has(fold(one.raw)) : !left.some((other) => same(one, other)));
  };

  /** What may stand and is still to look at: a figure that the model worked out, a year that nobody gave, a figure that came from another paragraph into the same words. */
  const doubtful = (edit: Edit): string[] => {
    const [was, fresh] = [old.get(idOf(edit) ?? ""), freshOf(edit)];
    const now = read(fresh);
    const fromNobody = now.filter((one) => (one.kind !== "name" && free(one.kind) && !isGiven(one)) || (one.kind === "date" && (one.raw.match(/\b(?:19|20)\d\d\b/g) ?? []).some((year) => !allDigits.has(year))));
    if (!was) return fromNobody.map(({ raw }) => raw);
    const [mine, theirs] = [new Set(keywords(was.text)), keywords(fresh)];
    const sameWords = translating || theirs.filter((word) => mine.has(word)).length * 2 >= mine.size;
    const came = now.filter((one) => sameWords && one.kind !== "name" && !free(one.kind) && ![...was.said, ...wanted].some((other) => same(one, other)) && before.some((other) => same(one, other))
      && was.said.some((other) => other.kind === one.kind && !now.some((left) => same(other, left))));
    return [...fromNobody, ...came, ...(translating ? turned(was.said, now) : [])].map(({ raw }) => raw);
  };

  /** The old figure in the place of the one that the model got wrong. */
  const mended = (edit: Edit, lost: (one: Said) => boolean): Edit => {
    const was = old.get(idOf(edit) ?? "")?.said ?? [];
    const { op } = edit;
    if (op.op !== "replace_block" || !("runs" in op.block) || !was.length) return edit;
    const now = read(blockText(op.block));
    const fixes = now.flatMap((one): Array<[Said, string]> => {
      if (isKnown(one)) return [];
      if (one.kind === "name") {
        const right = was.find((other) => other.kind === "name" && lost(other) && near(other.raw, one.raw));
        return right ? [[one, right.raw]] : [];
      }
      const mine = (list: Said[]): Said[] => list.filter(({ kind }) => kind === one.kind);
      const [wrong, missing] = [mine(now).filter((other) => !isKnown(other)), mine(was).filter(lost)];
      const right = wrong.length === missing.length ? missing[wrong.indexOf(one)] : mine(now).length === mine(was).length ? mine(was)[mine(now).indexOf(one)] : undefined;
      return right ? [[one, right.raw]] : [];
    });
    const runs = fixes.reverse().reduce((left, [{ start, end }, raw]) => replaceRange(left, start, end, raw), op.block.runs);
    return fixes.length ? { ...edit, op: { ...op, block: { ...op.block, runs } } } : edit;
  };

  /** What a change loses or makes up. `told` is what the person gave up themself. */
  const wrongIn = (edit: Edit, lost: (one: Said) => boolean, all: Set<string>): { bad: string[]; told: string[] } => {
    const now = read(freshOf(edit));
    const made = now.filter((one) => one.kind !== "name" && !isKnown(one)).map(({ raw }) => raw);
    const was = old.get(idOf(edit) ?? "");
    if (!was) return { bad: made, told: [] };
    const fresh = (kind: Fact["kind"]): number => now.filter((one) => one.kind === kind && !before.some((other) => same(one, other)) && isKnown(one)).length;
    const gone = was.said.filter((one, i) => lost(one) && !(translating && one.kind === "name") && !free(one.kind) && !(newDay && isDay(one)) && !(TAKES_OUT.test(asked) && ABOUT[one.kind]?.test(asked))
      // « Tuesday » may go when « March 3 » stays, and « Roy » when « Julie » does.
      && !was.said.some((other, k) => Math.abs(k - i) === 1 && other.kind === one.kind && (one.kind === "name" || isDay(one)) && Math.min(Math.abs(other.start - one.end), Math.abs(one.start - other.end)) <= 2 && !lost(other)))
      .filter((one, _, list) => list.filter(({ kind }) => kind === one.kind).length > fresh(one.kind));
    const givenUp = TO_A_SIZE.test(asked) || speaksOf(was.text) || (was.table && TAKES_OUT.test(asked) && /\b(?:tables?|tableaux?)\b/.test(asked));
    const silent = translating || givenUp || SHORTER.test(asked) ? [] : evidence.sentences(was.text).filter((one) => {
      const meant = [...new Set(keywords(one))];
      return meant.length > 2 && meant.filter((word) => all.has(word)).length < meant.length / 5;
    });
    const raws = [...new Set(gone.map(({ raw }) => raw))];
    return givenUp ? { bad: made, told: TAKES_OUT.test(asked) ? [] : raws } : { bad: [...made, ...raws, ...silent.map((one) => clip(one, 40))], told: [] };
  };

  const place = (edit: Edit): number => blocks.findIndex(({ id }) => id === (edit.op.op === "insert_block" ? edit.op.afterId : idOf(edit)));
  // Put right, a paragraph may be the one of before: then nothing changes in it.
  const missing = lostFrom(edits);
  let left = translating ? edits : edits.map((edit) => mended(edit, missing)).filter((edit) => edits.includes(edit) || freshOf(edit) !== textOf(edit));
  const back: string[] = [];
  const refused = new Set<string>();
  const toCheck = new Set<string>();
  let told: string[] = [];
  for (;;) {
    const lost = lostFrom(left);
    const all = new Set(keywords(after(left)));
    const found = left.map((edit) => ({ edit, ...wrongIn(edit, lost, all) }));
    told = found.flatMap((one) => one.told);
    // A line that is added holds something new: the person reads it with care, and it takes nothing away.
    const adds = ({ op }: Edit): boolean => op.op === "insert_block" && shape !== "whole";
    for (const { edit, bad } of found) if (translating || adds(edit)) for (const raw of bad) toCheck.add(raw);
    const wrong = translating ? [] : found.filter(({ edit, bad }) => bad.length > 0 && !adds(edit));
    if (!wrong.length) break;
    back.push(...wrong.flatMap(({ bad }) => bad));
    for (const { edit } of wrong) refused.add(idOf(edit) ?? "");
    // The words of a paragraph that comes back may stand in the one beside it, or its new ones may hold those of
    // one that was taken away: these go back too.
    const theirs = wrong.map(({ edit }) => ({ edit, at: place(edit), own: new Set(keywords(textOf(edit))) }));
    left = left.filter((edit) => theirs.every(({ edit: one, at, own }) => {
      if (edit === one || (edit.op.op === "delete_block" && Math.abs(place(edit) - at) === 1)) return false;
      const mine = new Set(keywords(textOf(edit)));
      return Math.abs(place(edit) - at) > 2 || [...new Set(keywords(freshOf(edit)))].filter((word) => own.has(word) && !mine.has(word)).length < 3;
    }));
  }
  const now = applyDocOps({ kind: "text", blocks }, left.map(({ op }) => op).filter(({ op }) => op !== "set_email"));
  const changed = new Set(left.map(({ op }) => (op.op === "insert_block" ? op.block.id : op.op === "replace_block" ? op.blockId : "")));
  const elsewhere = now.kind === "text" ? misplaced(blocks, now.blocks, changed) : [];
  for (const raw of [...left.flatMap(doubtful), ...elsewhere]) if (!read(raw).some((one) => wanted.some((other) => same(one, other)))) toCheck.add(raw);
  const list = (raws: Iterable<string>): string => [...new Set([...raws].map(withoutDot))].slice(0, 5).map((raw) => (locale === "fr" ? `«\u00a0${raw}\u00a0»` : `“${raw}”`)).join(", ");
  return { edits: left, refused: [...refused], notes: [...(back.length ? [SAY.keptAsItWas(locale, list(back))] : []), ...(told.length ? [SAY.gone(locale, list(told))] : []), ...(toCheck.size ? [SAY.toCheck(locale, list(toCheck))] : [])] };
}
