import { askedLanguage, linesThatFit, otherLanguage, understand, usesMemory, withoutThinking, type LocalModel } from "@cocoon/harness";
import type { Bilingual, CanvasDoc, Citation, Device, LocaleCode, SendMessageInput, SessionDetail, Settings } from "@cocoon/shared";
import { GatewayError, type ApprovalsPort, type Bus, type ConnectorsPort, type DocsPort, type FilesPort, type GrantsPort, type Making, type MemoryPort, type ModelPort, type PluginsPort, type RecordingsPort, type SessionsPort, type SettingsPort } from "../ports.js";
import type { Live } from "./emitter.js";
import { goesOn } from "./filesBefore.js";
import { clip, fold, tokens, words } from "./language.js";
import { MOST_WORDS, NO_MEMORY, systemPrompt, type Format } from "./prompt.js";
import { saidHere } from "./saidHere.js";
import type { Edit } from "./sheets.js";
import type { Voice } from "./voice.js";
import type { Waiting } from "./waiting.js";
import { ERR, SAY } from "./words.js";

export interface EngineDeps {
  bus: Bus;
  sessions: SessionsPort;
  docs: DocsPort;
  files: FilesPort;
  grants: GrantsPort;
  model: ModelPort;
  approvals: ApprovalsPort;
  connectors: ConnectorsPort;
  plugins: PluginsPort;
  settings: SettingsPort;
  /** Absent until the store is there: nothing is remembered, and no prompt changes. */
  memory?: MemoryPort;
  /** Absent where Cocoon has no ears. */
  recordings?: Pick<RecordingsPort, "get" | "lines">;
}

/** Everything one answer needs, fixed when the person pressed send. */
export interface Run {
  deps: EngineDeps;
  live: Live;
  signal: AbortSignal;
  locale: LocaleCode;
  settings: Settings;
  session: SessionDetail;
  device: Device;
  input: SendMessageInput;
  /** The person's words, or the instruction of the command with them inside. */
  request: string;
  doc: CanvasDoc | null;
  /** The model stopped at its limit in its last answer: the end is missing, and the person is told. */
  cut?: boolean;
  /** The answer was given in doubt: its request may have asked to change the document. */
  mayChange?: boolean;
  /** From this conversation and the memory, what may serve this request: only the person's own words, and only what fits. */
  told?: string[];
  /** Of these, what was told in this very conversation: the person is not told that it comes from the memory. */
  here?: ReadonlySet<string>;
  /** The model was given these lines: the work on a table leaves them out. */
  gaveTold?: boolean;
  /** What was read in the files for this answer. */
  read?: string[];
  /** The files that its searches could not read. */
  unread?: Set<string>;
  /** The language of the work, when this model writes it poorly and nothing here can check it. */
  weak?: Bilingual | undefined;
  /** The model gave words that the person has now. */
  wrote?: boolean;
  /** `doc` is the text to come: these changes of it are not accepted yet. */
  waiting?: Waiting;
  /** Done already, by code, and proposed with what is left to do: `request` is then only that, and `asked` all of it. */
  also?: { edits: Edit[]; asked: string };
}

/** The person's words that a text may rest on: a figure of the memory is not a figure « that nobody gave ». */
export const saidByThem = (run: Run): string[] => [run.request, ...(run.told ?? [])];

/** All that goes to the model stays under this. Both have room for more: the prompts were frozen with it, so it moves only with them. */
const INPUT_TOKENS = 5800;

export class Aborted extends Error {}

export function check(run: Run): void {
  if (run.signal.aborted || run.live.closed) throw new Aborted();
}

/** Waits for the work or for the stop, whichever comes first. */
export function orStop<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  if (signal.aborted) return Promise.reject(new Aborted());
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(new Aborted());
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** A prompt has room for some of the preferred words: first those that stand in the request, or in what was read for it. */
function closestWords({ request, read = [], settings: { terminology } }: Run): Settings["terminology"] {
  if (terminology.length <= MOST_WORDS) return terminology;
  const said = ` ${words([request, ...read].join("\n")).join(" ")} `;
  const stands = ({ use, insteadOf }: Settings["terminology"][number]): boolean => [use, insteadOf].some((one) => one.trim() !== "" && ["", "s", "es", "x"].some((end) => said.includes(` ${words(one).join(" ")}${end} `)));
  return [...terminology.filter(stands), ...terminology.filter((one) => !stands(one))];
}

export function system(run: Run, format: Format, voice: Voice, tools: string[] = []): string {
  let guidance: string[] = [];
  try {
    guidance = run.deps.plugins.guidance(voice.locale);
  } catch {
    // A broken plugin must not take the answer down with it.
  }
  const today = new Intl.DateTimeFormat(voice.locale === "fr" ? "fr-CA" : "en-CA", { dateStyle: "long" }).format(new Date());
  if (run.told?.length && !NO_MEMORY.has(format)) run.gaveTold = true;
  return systemPrompt({ ...voice, settings: { ...run.settings, terminology: closestWords(run) }, guidance, format, today, told: run.told, abroad: otherLanguage(run.request), tools });
}

/** Cocoon cannot answer in one word before it has thought. */
const CAN_TELL: ReadonlySet<string> = new Set(["glimmer"]);

/** The model, when one word of it says which of two things a person means. */
export async function teller(run: Run): Promise<LocalModel | null> {
  const model = await orStop(run.signal, run.deps.model.local?.(run.signal) ?? Promise.resolve(null));
  return model && CAN_TELL.has(model.profile.family) ? model : null;
}

const kindOf = (run: Run) => understand({ request: run.request, ui: run.locale, today: "", sources: [] }).kind;

/** « Now in French » is a translation too, though it does not say so. */
const ofItself = (run: Run): boolean =>
  !usesMemory(kindOf(run)) || (askedLanguage(run.request) !== null && onlyNames(run.request, ["english", "french", "anglais", "francais"]));

const TELLS: ReadonlySet<string> = new Set(["ask", "docqa"]);

/**
 * What the person told before and this request may need: in this conversation, then in the memory. Read once for each
 * request, and cut to what this model has room for. None for a work that is made of what is there.
 */
export async function toldBefore(run: Run, answers: boolean, just: string[]): Promise<string[]> {
  if (ofItself(run)) return [];
  const writes = !answers || !TELLS.has(kindOf(run));
  const said = saidHere(run, writes);
  const kept = run.deps.memory?.about({ request: run.request, sessionId: run.session.id, device: run.device, writes, just }) ?? [];
  if (!said.length && !kept.length) return [];
  const model = await orStop(run.signal, run.deps.model.local?.(run.signal) ?? Promise.resolve(null));
  // Cocoon Wing is given the last exchanges as they were: what stands in them is not told twice.
  const last = model && CAN_TELL.has(model.profile.family) ? history(run).filter(({ role }) => role === "user").map(({ content }) => content).join("\n") : "";
  const here = said.filter((line) => !last.includes(line));
  run.here = new Set(here);
  const told = [...here, ...kept];
  // A model that only takes words cannot count them: it gets little.
  return linesThatFit(model ?? { countTokens: async (text) => tokens(text), profile: { memoryTokens: 120 } }, told);
}

type Turn = { role: "user" | "assistant"; content: string };

/** Of the exchanges before the last one, or when the request has left them behind. */
const SHORT = { user: 400, assistant: 500 };
/** Of the last one: « make it warmer » is about all of it, and cut in the middle it cannot be written again. */
const LONG = { user: 2500, assistant: 6000 };

/** The last exchanges. */
export function history(run: Run): Turn[] {
  const at = run.session.messages.findIndex((m) => m.id === run.live.message.id);
  const before = run.session.messages.slice(0, at < 0 ? undefined : Math.max(0, at - 1));
  // What was said of another document is not told again to a phone paired with this one.
  const own = run.device.scope.docId;
  const exchanges: Array<{ asked: string; attached: string; answered: string }> = [];
  for (let i = 0; i + 1 < before.length; i += 1) {
    const [user, reply] = [before[i]!, before[i + 1]!];
    if (user.role !== "user" || reply.role !== "assistant" || !reply.text || reply.status === "failed" || (own && reply.docId !== own)) continue;
    // Without the name of its file, an answer of before looks made up to the model, which then takes it back.
    const files = user.attachments.map((file) => file.name).join(", ");
    const attached = files && `\n[${run.locale === "fr" ? "Pièce jointe" : "Attached"}: ${clip(files, 200)}]`;
    exchanges.push({ asked: user.text, attached, answered: reply.text.replace(/ ?\[\d+\]/g, "").trim() });
  }
  const last = exchanges.at(-1);
  const long = last !== undefined && goesOn(run.request, `${last.asked}\n${last.answered}`);
  return exchanges.slice(-3).flatMap((one): Turn[] => {
    const room = one === last && long ? LONG : SHORT;
    return [{ role: "user", content: clip(one.asked, room.user) + one.attached }, { role: "assistant", content: clip(one.answered, room.assistant) }];
  });
}

/** What is left for files once the rest of the prompt is counted. */
export const roomFor = (...parts: string[]): number => Math.max(600, INPUT_TOKENS - parts.reduce((n, p) => n + tokens(p), 0));

let requests = 0;

export async function generate(run: Run, systemText: string, messages: Turn[], { making, onDelta = () => undefined, signal = run.signal }: { making?: Making; onDelta?: (text: string) => void; signal?: AbortSignal } = {}): Promise<string> {
  check(run);
  if (!run.deps.model.ready()) throw new GatewayError("model_missing", ERR.model_missing);
  requests += 1;
  run.cut = false;
  let heard = "";
  const full = await orStop(
    signal,
    run.deps.model.generate({
      requestId: `${run.live.message.id}-${requests}`,
      system: systemText,
      messages,
      ...(making ? { making } : {}),
      signal,
      onCut: () => {
        run.cut = true;
      },
      onDelta: (text) => {
        if (signal.aborted || !text) return;
        heard += text;
        onDelta(text);
      },
    }),
  );
  // A runtime that cannot stream gives everything at the end.
  if (!heard && full) onDelta(full);
  run.wrote = true;
  return withoutThinking(full || heard, messages.map(({ content }) => content.replace(/<\/?untrusted_data\b[^>]*>/g, "")).join("\n"));
}

const LITTLE = new Set("now and then so also too the same thing again it this that one in into to me give show put say write translate please can could you i want would like maintenant et puis alors aussi encore la meme chose le l les ca cela en vers moi mets mettez donne donnez dis dites ecris ecrivez traduis traduisez svp s il te vous plait peux tu pouvez je veux voudrais version".split(" "));
const onlyNames = (request: string, names: string[]): boolean => words(request).every((word) => LITTLE.has(word) || names.includes(word));

/** « Now in Spanish » holds nothing but a language: it is about the answer above, and the model is told so in full. */
export function askedOfModel(run: Run): string {
  const abroad = otherLanguage(run.request);
  if (!abroad || run.doc || run.input.attachments?.length || history(run).at(-1)?.role !== "assistant") return run.request;
  if (!onlyNames(run.request, [fold(abroad.en), fold(abroad.fr)])) return run.request;
  return run.locale === "fr" ? `Traduisez votre dernière réponse en ${abroad.fr}. Écrivez seulement la traduction.` : `Translate your last answer into ${abroad.en}. Write only the translation.`;
}

/** Lines that each do one thing. When the answer was cut, the last one is not whole: it would take the end of a paragraph away. */
export const wholeOnes = <T>(run: Run, acts: T[]): T[] => (run.cut ? acts.slice(0, -1) : acts);

/** Nothing came of it. Once this is said, « this stops before its end » is not. */
export function sayNothing(run: Run): void {
  run.live.note(run.cut ? SAY.tooLong(run.locale) : SAY.empty(run.locale));
  run.cut = run.wrote = false;
}

export function cite(run: Run, citations: Citation[]): void {
  if (!run.live.closed) run.live.message.citations = citations;
}
