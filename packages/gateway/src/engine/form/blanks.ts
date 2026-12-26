import type { TextRun } from "@cocoon/shared";

export interface Blank {
  from: number;
  to: number;
  /** « Phone: » with nothing after it may be a title: it is filled when an answer is found, and never said to be missing. */
  loose?: boolean;
  /** A list to choose from, in Word: words of one's own do not belong there. */
  choice?: boolean;
  /** « [Your name] »: the blank says itself what goes there. */
  says?: string;
}

const CLICK = "(?:click or tap(?: here)?|click(?: here)?|tap here) to (?:enter|add|insert|type) (?:text|a date|your [a-z ]{2,30}|[a-z ]{2,30})|click here|(?:enter|type) (?:text|your text|a date)(?: here)?|(?:cliquez ou appuyez|cliquez|appuyez) ici pour (?:entrer|ajouter|saisir|taper) (?:du texte|une date|votre [\\p{L} ]{2,30}|[\\p{L} ]{2,30})|(?:entrez|saisissez|tapez) (?:du texte|votre texte|une date)(?: ici)?|cliquez ici";
const CHOOSE = "(?:choose|select) an? (?:item|date|option|building block)|(?:choisissez|sélectionnez) une? (?:élément|date|option|bloc de construction)";
const MARKS: ReadonlyArray<{ form: RegExp; choice?: boolean; says?: boolean }> = [
  // « |__|__|__| »: one box for each letter.
  { form: /\|?(?:_{1,4}[ ]?\|[ ]?){2,}(?:_{1,4}\|?)?/g },
  { form: /_{2,}(?:[ \t]{0,3}_{2,})*/g },
  { form: /(?:\.{4,}|…{2,})(?:[ \t]?(?:\.{4,}|…{2,}))*|(?:\. ){4,}\.?/g },
  { form: /[\u2002\u2003]{2,}/g },
  // « [1] » is a note, « [ ] » a box, « [x] » a box ticked.
  { form: /\[(?![ \u00a0]{0,3}\]|[xX✓\d]{1,3}\])[^[\]\n]{1,60}\]/g, says: true },
  { form: new RegExp(`(?<![\\p{L}\\p{N}])(?:${CLICK})\\.?`, "giu") },
  { form: new RegExp(`(?<![\\p{L}\\p{N}])(?:${CHOOSE})\\.?`, "giu"), choice: true },
];
const ROOM = /(?<=[\p{L}\p{N})?*][ \u00a0\u202f]?:)[ \t\u00a0]{3,}(?=\S)|(?<=[\p{L}\p{N})?*][ \u00a0\u202f]?:)[ \t\u00a0]*(?=\n|$)/gu;

/** What is drawn as a line by underlined spaces or tabs. */
function underlined(runs: readonly TextRun[]): Blank[] {
  const out: Blank[] = [];
  let at = 0;
  for (const run of runs) {
    const to = at + run.text.length;
    if (run.underline && !run.text.trim() && (run.text.length >= 3 || run.text.includes("\t"))) {
      const last = out.at(-1);
      if (last?.to === at) last.to = to;
      else out.push({ from: at, to });
    }
    at = to;
  }
  return out;
}

/** The places of a text where a person is to write, in their order. None is inside another one. */
export function blanksIn(text: string, runs: readonly TextRun[] = []): Blank[] {
  const found: Blank[] = underlined(runs);
  for (const { form, choice, says } of MARKS) {
    for (const match of text.matchAll(form)) found.push({ from: match.index, to: match.index + match[0].length, ...(choice ? { choice } : {}), ...(says && /\p{L}{2}/u.test(match[0]) ? { says: match[0].slice(1, -1) } : {}) });
  }
  const sure = found.sort((a, b) => a.from - b.from || b.to - a.to).filter((one, i, all) => !all.slice(0, i).some((other) => other.to > one.from));
  const rooms = [...text.matchAll(ROOM)].map((match): Blank => ({ from: match.index, to: match.index + match[0].length, ...(match[0].length < 3 ? { loose: true } : {}) }));
  // « Phone: » then a line to write on: the line is the place.
  return [...sure, ...rooms.filter((room) => !sure.some((one) => one.from <= room.to && one.to >= room.from))].sort((a, b) => a.from - b.from);
}

/** A cell with nothing in it, or only what says that something is to be written. */
export const isBlank = (text: string): boolean => !text.trim();

/** Ticked, or to be ticked: what stands beside it is for the person. */
export const ANY_BOX = /[\u2610-\u2612\u25a1\u25a0\u25fb\u25fc\u2751\u2752]|\[[ \u00a0xX✓]{0,3}\]|\((?: |\u00a0){1,3}\)/;

export interface Answer {
  from: number;
  to: number;
  text: string;
}

const SPACE = /\s/;
/** The answer with a space before it and after it when the words touch it. */
function spaced(whole: string, { from, to, text }: Answer): string {
  const [before, after] = [whole[from - 1], whole[to]];
  return `${before && !SPACE.test(before) && !/[("«[/]/.test(before) ? " " : ""}${text}${after && /[\p{L}\p{N}(]/u.test(after) ? " " : ""}`;
}

export function filledText(text: string, answers: readonly Answer[]): string {
  return [...answers].sort((a, b) => b.from - a.from).reduce((whole, one) => whole.slice(0, one.from) + spaced(whole, one) + whole.slice(one.to), text);
}

/** The same in the runs of a paragraph: each answer has the look of the place it takes. */
export function filledRuns(runs: readonly TextRun[], answers: readonly Answer[]): TextRun[] {
  const text = runs.map((run) => run.text).join("");
  let out = [...runs];
  for (const one of [...answers].sort((a, b) => b.from - a.from)) {
    const words = spaced(text, one);
    let at = 0;
    let put = false;
    out = out.map((run, i) => {
      const [start, end] = [at, at + run.text.length];
      at = end;
      const [from, to] = [Math.max(one.from, start) - start, Math.min(one.to, end) - start];
      const here = !put && one.from >= start && (one.from < end || (i === out.length - 1 && one.from === end));
      if (!here && from >= to) return run;
      put ||= here;
      return { ...run, text: run.text.slice(0, from) + (here ? words : "") + run.text.slice(Math.max(from, to)) };
    });
  }
  return out.filter((run) => run.text);
}
