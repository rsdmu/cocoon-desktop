import type { LocalModel } from "@cocoon/harness";
import type { CanvasDoc, Citation, Device, LocaleCode, SendMessageInput, SessionDetail, Settings } from "@cocoon/shared";
import { GatewayError, type ApprovalsPort, type Bus, type ConnectorsPort, type DocsPort, type FilesPort, type GrantsPort, type ModelPort, type PluginsPort, type SessionsPort, type SettingsPort } from "../ports.js";
import type { Live } from "./emitter.js";
import { clip, tokens } from "./language.js";
import { systemPrompt, type Format } from "./prompt.js";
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
}

/** All that goes to the model stays under this: the smallest has 8192 in all, 2048 of them for its answer. */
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

export function system(run: Run, format: Format, extra: { tools?: string[]; translating?: boolean } = {}): string {
  let guidance: string[] = [];
  try {
    guidance = run.deps.plugins.guidance(run.locale);
  } catch {
    // A broken plugin must not take the answer down with it.
  }
  const today = new Intl.DateTimeFormat(run.locale === "fr" ? "fr-CA" : "en-CA", { dateStyle: "long" }).format(new Date());
  return systemPrompt({ locale: run.locale, settings: run.settings, guidance, format, today, ...extra });
}

/**
 * The smallest model gives the same word to everything, right or wrong, and the medium one cannot answer in one
 * word before it has thought.
 */
const CAN_TELL: ReadonlySet<string> = new Set(["qwen4"]);

/** The model, when one word of it says which of two things a person means. */
export async function teller(run: Run): Promise<LocalModel | null> {
  const model = await orStop(run.signal, run.deps.model.local?.(run.signal) ?? Promise.resolve(null));
  return model && CAN_TELL.has(model.profile.family) ? model : null;
}

type Turn = { role: "user" | "assistant"; content: string };

/** The last exchanges, short, so « make it warmer » has something to hold on to. */
export function history(run: Run): Turn[] {
  const at = run.session.messages.findIndex((m) => m.id === run.live.message.id);
  const before = run.session.messages.slice(0, at < 0 ? undefined : Math.max(0, at - 1));
  // What was said of another document is not told again to a phone paired with this one.
  const own = run.device.scope.docId;
  const out: Turn[] = [];
  for (let i = 0; i + 1 < before.length; i += 1) {
    const [user, reply] = [before[i]!, before[i + 1]!];
    if (user.role !== "user" || reply.role !== "assistant" || !reply.text || reply.status === "failed" || (own && reply.docId !== own)) continue;
    // Without the name of its file, an answer of before looks made up to the model, which then takes it back.
    const files = user.attachments.map((file) => file.name).join(", ");
    const attached = files && `\n[${run.locale === "fr" ? "Pièce jointe" : "Attached"}: ${clip(files, 200)}]`;
    out.push({ role: "user", content: clip(user.text, 400) + attached }, { role: "assistant", content: clip(reply.text.replace(/ ?\[\d+\]/g, ""), 500) });
  }
  return out.slice(-6);
}

/** What is left for files once the rest of the prompt is counted. */
export const roomFor = (...parts: string[]): number => Math.max(600, INPUT_TOKENS - parts.reduce((n, p) => n + tokens(p), 0));

let requests = 0;

export async function generate(run: Run, systemText: string, messages: Turn[], onDelta: (text: string) => void = () => undefined, signal: AbortSignal = run.signal): Promise<string> {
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
  return full || heard;
}

/** Lines that each do one thing. When the answer was cut, the last one is not whole: it would take the end of a paragraph away. */
export const wholeOnes = <T>(run: Run, acts: T[]): T[] => (run.cut ? acts.slice(0, -1) : acts);

/** Nothing came of it. Once this is said, « this stops before its end » is not. */
export function sayNothing(run: Run): void {
  run.live.note(run.cut ? SAY.tooLong(run.locale) : SAY.empty(run.locale));
  run.cut = false;
}

export function cite(run: Run, citations: Citation[]): void {
  if (!run.live.closed) run.live.message.citations = citations;
}
