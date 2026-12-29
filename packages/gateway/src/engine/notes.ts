import { askedLanguage, daysSaid, FIRST_LINES, numbersGiven, numbersSaid, type LocalModel } from "@cocoon/harness";
import type { LocaleCode, Recording, Spoken } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { fence } from "./context.js";
import { clip, fold, tokens, words } from "./language.js";
import { NOTES } from "./prompt.js";
import { check, cite, generate, orStop, sayNothing, type EngineDeps, type Run } from "./run.js";
import { numbersIn } from "./sheets.js";
import { BAD, ERR, NOTED, STEP } from "./words.js";

/**
 * « Write the notes » of a meeting: what was decided, what is to be done, each with its moment. The model names the
 * lines and gives the words. Code gives the times, and leaves out a figure or a date that nobody said there.
 */

/** One thing said, or typed meanwhile, as the model reads it after its number. */
interface Line { n: number; at: number; text: string; typed: boolean }
interface Item { decided: boolean; line: Line; text: string; who: string; when: string }

/** What is read at a time. A part begins a little before the end of the one before: a decision may stand across. */
const PART_TOKENS = 5500;
const AGAIN = 6;
/** Room for the answer, beside the thoughts. */
const ANSWER_TOKENS = 532;
const THOUGHT_TOKENS = 768;
/** « Near that line »: some minutes before and after. */
const NEAR = 40;
const LONGEST = 400;

const labelOf = ({ names }: Recording, speaker: number, locale: LocaleCode): string => names[speaker] || `${locale === "fr" ? "Voix" : "Voice"} ${speaker}`;

function linesOf(meeting: Recording, said: readonly Spoken[], locale: LocaleCode): Line[] {
  const colon = locale === "fr" ? " : " : ": ";
  const all = [
    ...said.map(({ from, speaker, text }) => ({ at: from, typed: false, text: `${speaker ? labelOf(meeting, speaker, locale) + colon : ""}${text}` })),
    ...meeting.typed.map(({ at, text }) => ({ at, typed: true, text: `[note] ${clip(text, LONGEST)}` })),
  ];
  return all.sort((a, b) => a.at - b.at).map((line, i) => ({ ...line, n: i + 1, text: line.text.replace(/\s+/g, " ") }));
}

function partsOf(lines: Line[]): Line[][] {
  const parts: Line[][] = [[]];
  let held = 0;
  for (const line of lines) {
    const cost = tokens(line.text) + 4;
    if (held + cost > PART_TOKENS) {
      const again = parts.at(-1)!.slice(-AGAIN);
      parts.push(again);
      held = again.reduce((sum, { text }) => sum + tokens(text) + 4, 0);
    }
    parts.at(-1)!.push(line);
    held += cost;
  }
  return parts;
}

const modelOf = (run: Run): Promise<LocalModel | null> => orStop(run.signal, run.deps.model.local?.(run.signal) ?? Promise.resolve(null));

/** Both models think first here: so it was tried. A tuned file too, like sheets and slides, until it is measured both ways. */
async function ask(run: Run, locale: LocaleCode, lines: Line[]): Promise<string> {
  const system = [...FIRST_LINES[locale], ...(locale === "fr" ? ["Vouvoyez la personne."] : [])].join("\n");
  const content = `${NOTES[locale]}\n\n${fence("meeting", lines.map(({ n, text }) => `${n} ${text}`).join("\n"))}`;
  const model = await modelOf(run);
  if (!model) return generate(run, system, [{ role: "user", content }]);
  const { text, finish } = await orStop(run.signal, model.generate({ messages: [{ role: "system", content: system }, { role: "user", content }], kind: "rewrite", think: true, thinkTokens: THOUGHT_TOKENS, maxTokens: ANSWER_TOKENS, signal: run.signal }));
  run.cut = finish !== "stop";
  return text;
}

const NOT_SAID = /^(?:(?:not|non|pas|jamais) (?:said|specified|given|named|mentioned|known|stated|set|clear|dite?s?|precisee?s?|mentionnee?s?|nommee?s?|donnee?s?|fixee?s?|attribuee?s?|definie?s?|assigned|de (?:date|nom))\b|(?:no (?:one|date|name|deadline)|nobody|none|n\/?a|unknown|unspecified|tbd|personne|aucune?|inconnue?|date (?:not|non)|nom non|sans (?:date|nom)|a (?:determiner|preciser|definir))\b|(?:i|me|we|us|you|je|moi|nous|vous|tu|toi|on)$)/;
/** « (not said) », « — »: an empty place. */
const place = (text = ""): string => {
  const bare = text.replace(/[*_`]/g, "").trim();
  return !/[\p{L}\d]/u.test(bare) || NOT_SAID.test(fold(bare).replace(/^[^a-z\d]+/, "")) ? "" : bare.replace(/[\s.;,]+$/, "");
};

/** « DECIDED 12: … », and the forms that a model gives it: « **Décidé 1, 2 :** … », « TO DO 5. … ». Then the numbers, and the words. */
const MARK = /^[^\p{L}\d]*(?:(d[eé]cid(?:ed|[eé]e?s?)|d[eé]cisions?)|to[ -]?do|[aà] faire)(?!\p{L})(.*)$/iu;
const NUMBERED = /^\W*(\d+(?:\s*(?:[,&–-]|and|et|to|à)\s*\d+)*)\W*?[:.)–—-]\s*(.+)$/;
const NOTHING = /^\W*(?:nothing|rien)(?:[ '’\p{L}]{0,40})\W*$/iu;
const FIGURE = /\d{1,3}(?:[ \u00a0\u202f,.]\d{3})+(?!\d)(?:[.,]\d+)?|\d+(?:[.,]\d+)?/g;

/** What was said near a line: every number in it, and the days and months. What was typed there was not said. */
function saidNear(lines: readonly Line[], { n }: Line): { numbers: Set<number>; days: Set<string> } {
  const near = lines.filter((one) => !one.typed && Math.abs(one.n - n) <= NEAR);
  const numbers = new Set(near.flatMap(({ text }) => {
    const own = [...numbersIn(text), ...numbersSaid(text)];
    // « 7 in the evening » is written 19 h.
    return /\bp\.? ?m\b|\b(?:evening|tonight|afternoon|soir|apres-midi)\b/.test(fold(text)) ? [...own, ...own.map((one) => one + 12)] : own;
  }));
  return { numbers, days: new Set(near.flatMap(({ text }) => daysSaid(text))) };
}

function isSaid(text: string, lines: readonly Line[], line: Line): boolean {
  const { numbers, days } = saidNear(lines, line);
  const inWords = numbersGiven(text);
  return (text.match(FIGURE) ?? []).every((one) => [...numbersIn(one)].some((n) => numbers.has(n)))
    && daysSaid(text).every((day) => days.has(day))
    && inWords.every((run) => run.every((n) => numbers.has(n)) || (run.length === 2 && numbers.has(run[0]! * 100 + run[1]!)));
}

/** A voice of the meeting, or somebody that it names. */
function isNamed(who: string, heard: ReadonlySet<string>, labels: readonly string[]): boolean {
  if (/\d/.test(who)) return labels.includes(who);
  const names = words(who).filter((word) => !/^(?:and|et|the|l[ea]?|les)$/.test(word));
  return names.length > 0 && names.every((word) => heard.has(word));
}

/**
 * What the model wrote for one part. `left`: of each line that is not kept, because nothing said there bears it out or
 * because it could not be read, whether it was a decision; null when that is not known. `isForm`: it is an answer.
 */
function read(answer: string, part: readonly Line[], all: readonly Line[], labels: readonly string[]): { items: Item[]; left: Array<boolean | null>; isForm: boolean } {
  const heard = new Set(words(all.flatMap(({ text, typed }) => (typed ? [] : [text])).join("\n")));
  // « Voice 2 brings the tables »: this 2 is a name, and nobody said it. « Voice 12 » goes before « Voice 1 ».
  const unnamed = (text: string): string => labels.reduceRight((rest, label) => rest.replaceAll(label, " "), text);
  const spoken = all.map((line) => ({ ...line, text: unnamed(line.text) }));
  const left: Array<boolean | null> = [];
  let isForm = false;
  const items = answer.split("\n").map((raw) => raw.trim()).flatMap((raw): Item[] => {
    const mark = MARK.exec(raw);
    isForm ||= Boolean(mark) || NOTHING.test(raw);
    // A title above the lines, or a rule under them, says nothing by itself.
    if (!/[\p{L}\d]/u.test(mark ? mark[2]! : raw) || (!mark && (NOTHING.test(raw) || /:\W*$/.test(raw)))) return [];
    const decided = mark && Boolean(mark[1]);
    const [, numbers = "", rest = ""] = NUMBERED.exec(mark?.[2] ?? "") ?? [];
    const line = (numbers.match(/\d+/g) ?? []).map((n) => part.find((one) => one.n === Number(n))).find((one) => one && !one.typed);
    const [text = "", who = "", when = ""] = rest.split("|").map(place);
    if (decided === null || !line || !text || !isSaid(unnamed(`${text} ${when}`), spoken, line)) {
      left.push(decided);
      return [];
    }
    return [{ decided, line, text: clip(text, LONGEST), who: isNamed(who, heard, labels) ? who : "", when }];
  });
  return { items, left, isForm };
}

const sameWords = (a: Item, b: Item): boolean => fold(a.text) === fold(b.text);
/** The later part wins: it knows what came after. */
const joined = (before: Item[], items: Item[], first: number): Item[] => [
  ...before.filter((old) => !items.some((one) => one.decided === old.decided && (sameWords(one, old) || (one.line.n === old.line.n && old.line.n >= first)))),
  ...items.filter((one, i) => !items.slice(i + 1).some((other) => other.decided === one.decided && sameWords(one, other))),
];

const WITH_WORD = /^(?:before|by|on|in|at|until|after|next|this|today|tomorrow|tonight|every|as soon|avant|d'ici|des|le|la|les|en|a|au|pour|dans|apres|demain|aujourd'hui|ce|cette|chaque|jusqu|d[eu]s? que)\b/;
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const ended = (text: string): string => (/[?!…]$/.test(text) ? text : `${text}.`);
function said({ decided, text, who, when }: Item, locale: LocaleCode): string {
  if (decided) return ended(capital(text));
  const until = when && !fold(text).includes(fold(when)) ? `${WITH_WORD.test(fold(when)) ? " " : ", "}${when}` : "";
  return `${ended(capital(text) + until)} ${who ? ended(who) : NOTED.nobody[locale]}`;
}

const pad = (n: number): string => String(n).padStart(2, "0");
/** « 0:27 », « 1:02:05 » */
function clock(at: number): string {
  const [h, m, s] = [Math.floor(at / 3600), Math.floor(at / 60) % 60, Math.floor(at) % 60];
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function wordsSaid({ lines }: NonNullable<EngineDeps["recordings"]>, id: string): Spoken[] {
  const out: Spoken[] = [];
  for (let page = lines(id, 0); page.lines.length; page = lines(id, out.length)) out.push(...page.lines);
  return out;
}

export async function writeNotes(run: Run, id: string): Promise<void> {
  const { recordings, model } = run.deps;
  const meeting = recordings?.get(id);
  if (!recordings || meeting?.sessionId !== run.session.id) throw new GatewayError("not_found", BAD.shape);
  // One that failed keeps the words found before.
  if (meeting.state !== "ready" && meeting.state !== "failed") throw new GatewayError("bad_request", BAD.meeting);
  if (!model.ready()) throw new GatewayError("model_missing", ERR.model_missing);

  const locale = askedLanguage(run.request) ?? run.locale;
  const all = linesOf(meeting, wordsSaid(recordings, id), locale);
  const labels = Array.from({ length: meeting.speakers }, (_, i) => labelOf(meeting, i + 1, locale));
  const parts = all.some(({ typed }) => !typed) ? partsOf(all) : [];
  if (parts.length && model.isAway?.()) {
    const back = run.live.step("read", STEP.back);
    await modelOf(run);
    run.live.mark(back, "done");
  }
  const step = run.live.step("write", STEP.writing);
  const left: Array<boolean | null> = [];
  let [items, cut]: [Item[], boolean] = [[], false];
  for (const [i, part] of parts.entries()) {
    if (parts.length > 1) run.live.progress(step, `${i + 1}/${parts.length}`);
    const answer = await ask(run, locale, part);
    check(run);
    // The last line of an answer that was cut is not whole.
    const own = read(run.cut ? answer.replace(/[^\n]*$/, "") : answer, part, all, labels);
    if (!own.isForm) throw new GatewayError("model_failed", ERR.model_failed);
    cut ||= Boolean(run.cut);
    items = joined(items, own.items, part[0]!.n);
    left.push(...own.left);
  }
  run.cut = cut;
  run.live.mark(step, "done");
  if (left.length) run.live.message.leftOut = left.length;
  if (!items.length && (left.length || cut)) return sayNothing(run);

  const shown = [true, false].map((decided) => items.filter((one) => one.decided === decided).sort((a, b) => a.line.n - b.line.n));
  const order = shown.flat();
  const blocks = shown.flatMap((some, i) => {
    const [title, none] = i ? [NOTED.todo, NOTED.noTask] : [NOTED.decided, NOTED.nothing];
    // « Nothing was decided » is not said when a decision was left out, or may stand in what is missing.
    if (!some.length && (cut || left.includes(i === 0) || left.includes(null))) return [];
    return [`**${title[locale]}**\n\n${some.length ? some.map((one) => `- ${said(one, locale)} [${order.indexOf(one) + 1}]`).join("\n") : none[locale]}`];
  });
  run.live.say(blocks.join("\n\n"));
  cite(run, order.map(({ line }) => ({ sourcePath: id, fileName: meeting.title, location: clock(line.at), excerpt: clip(line.text, 280), at: line.at })));
}
