import { askedLanguage, isElsewhere, otherLanguage, understand, type TaskKind } from "@cocoon/harness";
import type { LocaleCode } from "@cocoon/shared";
import type { Source } from "./context.js";
import { docSource } from "./material.js";
import { SPEAKS, userPrompt, type Format } from "./prompt.js";
import type { Run } from "./run.js";
import { languageOfSheets } from "./sheetLanguage.js";

/** The language of the words to come, and whether they say « tu ». */
export interface Voice {
  locale: LocaleCode;
  familiar: boolean;
  /** A text in a third language keeps the language it has. */
  itsOwn?: boolean;
  /** The text itself is wanted in another language, and nothing else changes. */
  translates?: boolean;
}

/** What makes something new, and as what. Every other form changes the open document. */
const MAKES: Partial<Record<Format, TaskKind | undefined>> = { write: undefined, email: "email", slides: "slides", table: "sheet" };
/** Enough of a text to tell its language. */
const ENOUGH = 4000;

/**
 * A text to change keeps its language and its « tu » or « vous », whatever the language of the order. The harness decides
 * both, for the simple way too: the same request must not be read in two ways.
 */
export function voiceOf(run: Run, format: Format, sources: Source[] = []): Voice {
  if (SPEAKS.has(format)) return { locale: askedLanguage(run.request) ?? run.locale, familiar: false };
  const makes = format in MAKES;
  const from = makes ? sources : run.doc ? [docSource(run.doc, run.locale)] : [];
  const kind = run.doc?.content.kind;
  const text = from.flatMap((one) => one.passages.map((passage) => passage.text)).join("\n").slice(0, ENOUGH);
  const hint = MAKES[format];
  const task = understand({
    request: run.request,
    ui: run.locale,
    today: "",
    sources: makes && text ? [{ id: "d1", name: "", kind: "text", paragraphs: [text] }] : [],
    ...(makes ? {} : { target: { blocks: [{ id: "b1", kind: "paragraph", text }] } }),
    ...(hint ? { hint } : {}),
  });
  const abroad = otherLanguage(run.request);
  const translates = task.kind === "translate";
  if (!makes && !translates && !abroad && (kind === "text" || kind === "email") && !askedLanguage(run.request) && isElsewhere(text)) return { locale: run.locale, familiar: false, itsOwn: true };
  // « Renée » makes no sheet French: read so, it is read again without its names. To translate, the sheet itself must say it is English.
  const open = makes || askedLanguage(run.request) ? undefined : run.doc?.content;
  const isNamesOnly = open?.kind === "sheet" && task.out === (translates ? "en" : "fr") && languageOfSheets(open.sheets, translates ? "fr" : run.locale) === "en";
  const out = !isNamesOnly ? task.out : translates ? "fr" : "en";
  // A third language: the model is spoken to in the language of the person.
  return { locale: abroad?.alone ? run.locale : out, familiar: task.address === "tu", translates };
}

/** What the model reads last: what the request is about, then the request, in the language of the answer. */
export const orderIn = (run: Run, voice: Voice, parts: string[], request = run.request): string => userPrompt(voice.locale, request, parts);
