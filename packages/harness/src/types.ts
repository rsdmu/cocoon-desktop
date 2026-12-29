/**
 * The words the four parts of the harness share: model, evidence, recipes, checks.
 *
 *   understand → evidence → recipe steps → checks → repair → deliver
 *
 * Code plans, finds, counts and checks. The model writes short pieces with all it needs in front
 * of it. What cannot be verified is said, never hidden. Nothing here knows a product or a server.
 */
export type Lang = "en" | "fr";
export interface Both { en: string; fr: string }
/** UTF-16 offsets. */
export interface Span { start: number; end: number }

/* ───────── The model ───────── */

export type StepKind = "choose" | "extract" | "write" | "rewrite" | "translate";
export interface Sampling { temperature: number; topP?: number; topK?: number; minP?: number; repeatPenalty?: number; dryMultiplier?: number }

export interface ModelProfile {
  id: string;
  family: string;
  /** What the server really has; the useful sizes below stay well under it. */
  contextTokens: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  evidenceTokens: number;
  /** For what the person asked Cocoon to remember. */
  memoryTokens: number;
  maxPassages: number;
  /** Request fields that turn thinking off and, where it helps, on. */
  thinking: {
    off: Record<string, unknown>;
    on?: Record<string, unknown>;
    budgetTokens?: number;
    /** The tokens that open an answer, for a model that thinks even at its lowest effort: it is held to them. */
    opening?: readonly string[];
    /** What begins another message after an answer that was opened: it is not for the person. */
    stop?: string;
  };
  sampling: Record<StepKind, Sampling>;
  /** How much of a text one step may be given to write again. */
  wordsPerPiece: number;
}

export interface Message { role: "system" | "user" | "assistant"; content: string }

/** An answer whose form cannot be wrong: a grammar for the server, a parser that trusts nothing. */
export interface Shape<T> {
  grammar: string;
  parse(text: string): T | undefined;
  maxTokens: number;
  /** The form in words, added to the last message: a grammar alone forces a word the model did not mean. */
  ask?: string;
}

export interface GenerateRequest {
  messages: Message[];
  kind: StepKind;
  maxTokens: number;
  shape?: Shape<unknown>;
  sampling?: Partial<Sampling>;
  think?: boolean;
  /** Room for the thoughts, when a step was measured with another than the profile gives. */
  thinkTokens?: number;
  stop?: string[];
  seed?: number;
  /** Ask for the probabilities of the first tokens: the judge, the doubts. */
  topProbs?: number;
  /** A text for the person, that no step checks after: it may say a sentence many times. Only an exact loop ends it. */
  asItComes?: true;
  signal: AbortSignal;
  onDelta?(text: string): void;
}
export type Finish = "stop" | "length" | "loop" | "runaway" | "timeout" | "cancelled";
export interface GenerateResult {
  text: string;
  finish: Finish;
  usage: { prompt: number; cached?: number; output: number };
  /** For each token, when asked: what else could have stood there. */
  probs?: Array<{ token: string; p: number; top: Array<{ token: string; p: number }> }>;
}
export interface LocalModel {
  readonly profile: ModelProfile;
  generate(request: GenerateRequest): Promise<GenerateResult>;
  countTokens(text: string): Promise<number>;
  /** From real timings, once there are some. */
  estimateMs(promptTokens: number, outputTokens: number): number;
}

/* ───────── Facts: one ledger for the writer and for the checks ───────── */

export type FactKind =
  | "number" | "money" | "percent" | "quantity" | "date" | "time" | "code" | "email" | "phone" | "url" | "address" | "name"
  | "decision" | "owner" | "deadline" | "question" | "request";

export interface Quantity { n: number; unit?: string; currency?: string; approx?: boolean }

export interface Fact {
  id: string;
  kind: FactKind;
  raw: string;
  /** The same in both languages: « 4 $ » and « $4 » give one key, « €400 » another. */
  key: string;
  value?: Quantity;
  from: "source" | "request" | "computed";
  /** Where it was read. */
  passage?: string;
  sentence: string;
  /** In the text the facts were read from. */
  span?: Span;
  /** The word it belongs to: « seats », « reserved ». */
  label?: string;
  /** Names, owners and the like are found by habit: they warn, they never block. */
  certain: boolean;
}

/* ───────── Sources and evidence ───────── */

export type Place =
  | { kind: "paragraph"; n: number; blockId?: string }
  | { kind: "page"; page: number; n: number }
  | { kind: "row"; table: string; row: number }
  | { kind: "cell"; sheet: string; ref: string }
  | { kind: "slide"; slide: number; part: "title" | "body" | "notes" }
  | { kind: "mail"; turn: number; from?: string; date?: string };

export interface Passage { id: string; doc: string; text: string; place: Place; heading?: string }
export interface TableCell { raw: string; value?: Quantity; place: Place }
export interface Table { id: string; doc: string; title?: string; headers: string[]; rows: TableCell[][]; totals: number[] }

export type SourceInput = { id: string; name: string; /** The block ids of the paragraphs, when the product has some. */ blockIds?: string[] } & (
  | { kind: "text"; paragraphs: string[] }
  | { kind: "pages"; pages: string[] }
  | { kind: "sheet"; sheets: Array<{ name: string; rows: string[][] }> }
  | { kind: "slides"; slides: Array<{ title?: string; body: string; notes?: string }> }
  | { kind: "mail"; turns: Array<{ from?: string; date?: string; subject?: string; text: string }> }
);

export interface SourceDoc { id: string; name: string; lang: Lang; passages: Passage[]; tables: Table[] }

/** A result made by code, with the way it was made. */
export interface Computed { text: Both; steps: string; facts: Fact[]; places: Place[]; skipped: string[] }
export interface Omission { doc: string; say: Both }

export interface TermHit { source: string; use: string; avoid: string[] }
/** A person's own words for things; it wins over the shipped glossary. */
export interface OwnTerm { use: string; insteadOf: string }

export interface Evidence {
  /** Fenced, numbered `[1]`…, ready to stand in a prompt. */
  prompt: string;
  /** `[n]` is `passages[n - 1]`. */
  passages: Passage[];
  facts: Fact[];
  computed: Computed[];
  terms: TermHit[];
  omitted: Omission[];
  /** `none`: not one word of the question is in the sources, and code answers so. */
  coverage: "full" | "partial" | "none";
}

export interface Embedder { embed(texts: string[]): Promise<Float32Array[]> }

/* ───────── The task ───────── */

export type TaskKind =
  | "rewrite" | "shorten" | "simplify" | "correct" | "email" | "reply" | "summary" | "docqa" | "translate"
  | "letter" | "report" | "sheet" | "slides" | "ask";

export interface Demand { id: string; text: string; verb: "include" | "exclude" | "ask" | "order" | "compute" | "style" | "do" }
export type Limit =
  | { of: "words" | "sentences" | "bullets" | "paragraphs"; max?: number; min?: number }
  | { of: "subject" };

/** The name of the open text when it is read as a source: « sum this up ». */
export const OPEN_TEXT = "open-text";

/** What the product hands over. */
export interface TaskInput {
  request: string;
  /** The language of the interface: only when the request does not say one. */
  ui: Lang;
  sources: SourceInput[];
  /** The text to change, block by block, when there is one. */
  target?: { blocks: Array<{ id: string; text: string; kind: "heading" | "paragraph" | "list_item" | "quote" }>; selected?: string[] };
  /** The product already knows: a button, a plugin's command, the kind of the open document. */
  hint?: TaskKind;
  tone?: "neutral" | "warm" | "formal" | "plain";
  terms?: OwnTerm[];
  guidance?: string[];
  /** What the person asked Cocoon to remember and that may serve here, in their words. */
  told?: string[];
  signature?: { name: string; closing: string };
  /** The task this one continues: « shorter », « now in French ». */
  previous?: Task;
  today: string;
}

export interface Task {
  id: string;
  kind: TaskKind;
  input: TaskInput;
  out: Lang;
  demands: Demand[];
  limits: Limit[];
  /** Quoted words and names the person said to keep. */
  keep: string[];
  address: "vous" | "tu";
  /** 0 to 1: how far the first kind stands from the second. */
  sure: number;
  tier: "fast" | "normal" | "careful";
}

/* ───────── Checks ───────── */

export type Severity = "critical" | "major" | "minor";
export interface Finding {
  check: string;
  severity: Severity;
  /** Who mends it: code with `fix`, the model on one sentence, a new draft, or the person who is told. */
  remedy: "code" | "sentence" | "resample" | "tell";
  span?: Span;
  note: Both;
  fix?: string;
}
/** What a draft is held to. Made by code, from the task and its evidence. */
export interface Brief {
  task: Pick<Task, "kind" | "out" | "limits" | "demands" | "address" | "keep">;
  /** Everything a true sentence may rest on, the request included. */
  sources: Array<{ n: number; text: string }>;
  /** What the person said in earlier conversations: no invention, but no source either. It is never shown, nor given as what should stand there. */
  told?: { text: string; facts: Fact[] };
  facts: Fact[];
  /** Keys that must be in the draft. */
  required: string[];
  /** Aligned sentences, for a translation or a rewrite. */
  pairs?: Array<{ source: string; draft: string }>;
  questions: string[];
  terms: TermHit[];
  /** What Cocoon really did: « attached ». Everything else may not be claimed. */
  done: string[];
}
export interface Check { id: string; kinds: TaskKind[] | "all"; run(draft: string, brief: Brief): Finding[] }
export interface Verdict { text: string; findings: Finding[]; status: "clean" | "usable" | "unverified"; rounds: number }

/* ───────── Recipes and the run ───────── */

export type PieceKind = "heading" | "paragraph" | "list_item" | "quote";
/** A part of the work. With `blockId` it replaces that block; without, it is new. */
export interface Piece { id: string; blockId?: string; kind: PieceKind; level?: number; ordered?: boolean; text: string; state: "draft" | "checked" | "flagged"; findings: Finding[] }

export type Outcome =
  | { kind: "answer"; text: string; /** There was no text to work on. */ empty?: true; citations: Array<{ n: number; passage: Passage; quote: string }>; findings: Finding[]; notes: Both[] }
  | { kind: "document"; title: string; pieces: Piece[]; findings: Finding[]; notes: Both[] }
  | { kind: "email"; subject: string; pieces: Piece[]; findings: Finding[]; notes: Both[] }
  | { kind: "edit"; pieces: Piece[]; findings: Finding[]; notes: Both[] }
  | { kind: "cells"; cells: Array<{ sheet: string; ref: string; formula: string }>; notes: Both[] }
  | { kind: "slides"; title: string; slides: Array<{ title: string; bullets: string[] }>; notes: Both[] };

export type HarnessEvent =
  | { type: "step"; id: string; say: Both; state: "running" | "done" | "failed" }
  /** Words of an answer as they come; a piece of a document when it stands. */
  | { type: "delta"; text: string }
  | { type: "piece"; piece: Piece }
  /** For measurement: numbers only, never a word of the person. */
  | { type: "trace"; step: string; ms: number; promptTokens: number; cachedTokens: number; outputTokens: number; finish: Finish };

export interface RunIO { signal: AbortSignal; emit(event: HarnessEvent): void }

/** What a recipe works with. Every part is given, so each can be replaced or measured alone. */
export interface Kit {
  model: LocalModel;
  evidence: EvidencePort;
  checks: ChecksPort;
  io: RunIO;
}
export interface EvidencePort {
  prepare(input: { question: string; task: Pick<Task, "kind" | "out" | "input">; budget: number }): Promise<Evidence>;
  facts(text: string, lang: Lang, from: Fact["from"]): Fact[];
  terms(text: string, from: Lang, to: Lang, own: OwnTerm[]): TermHit[];
  detect(text: string): Lang;
  sentences(text: string): string[];
}
export interface ChecksPort {
  polish(draft: string, brief: Brief): string;
  verify(draft: string, brief: Brief): Finding[];
  /** Polish, verify, mend at most twice, keep the best ever seen. */
  settle(draft: string, brief: Brief, finish: Finish, tools: { model: LocalModel; signal: AbortSignal; onRepair?(note: Both): void }): Promise<Verdict>;
}
export interface Recipe { kinds: TaskKind[]; run(task: Task, kit: Kit): Promise<Outcome> }
export interface Harness { run(input: TaskInput, io: RunIO): Promise<{ task: Task; outcome: Outcome }> }
