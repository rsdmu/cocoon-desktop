import type { Citation } from "@cocoon/shared";
import type { Given } from "../given.js";
import { clip } from "../language.js";
import { cite, orStop, type Run } from "../run.js";
import { SAY } from "../words.js";
import type { Field } from "./fields.js";
import type { Found } from "./match.js";
import { fieldsOfPdf } from "./pdf.js";
import { roleOf } from "./whom.js";

/**
 * A PDF whose lines are only printed: nobody can type in it. The answers come in the conversation, page by page, for the
 * person to write on paper or with the program of their choice.
 */

/** `MOST_PAGES` of `pdf_blanks.py`. */
export const PAGES_READ = 30;

/** The places to write in, as code sees them: a line, an empty cell, the room after « Name: ». A box to tick is the person's. */
export async function printedFields(run: Run, { blanksFrom }: Given): Promise<Field[]> {
  if (!blanksFrom) return [];
  try {
    const found = (await orStop(run.signal, run.deps.files.blanks(blanksFrom()))).filter(({ type }) => type === "text");
    // « Rowing club », over all of it: whose form it is, and not who fills it in.
    const [title = "", another] = new Set(found.map(({ part }) => part ?? ""));
    return fieldsOfPdf(another === undefined && !roleOf(title) ? found.map((one) => ({ ...one, part: "" })) : found);
  } catch (error) {
    if (run.signal.aborted) throw error;
    return [];
  }
}

/** « - Phone: 418 555-0123 [1] », under the number of its page. `named` says whose phone it is. */
export function sayWhatToWrite(run: Run, found: ReadonlyMap<Field, Found>, named: (field: Field) => string): void {
  const places: Citation[] = [];
  const numberOf = (source: Citation): number => {
    const at = places.findIndex((one) => one.sourcePath === source.sourcePath && one.excerpt === source.excerpt);
    return at >= 0 ? at + 1 : places.push(source);
  };
  const pages = new Map<number, string[]>();
  for (const [field, { value, sources }] of found) {
    const page = field.pdf!.page;
    const marks = [...new Set(sources.map(numberOf))].map((n) => ` [${n}]`).join("");
    pages.set(page, [...(pages.get(page) ?? []), `- ${clip(field.label, 80).replace(/[:.;\s]+$/, "")}${named(field)}${run.locale === "fr" ? "\u00a0:" : ":"} ${value.replace(/\s*\n\s*/g, ", ")}${marks}`]);
  }
  const lists = [...pages].sort(([a], [b]) => a - b).map(([page, lines]) => `**Page ${page}**\n${lines.join("\n")}`);
  run.live.say([SAY.onlyPrinted(run.locale), ...lists].join("\n\n"));
  cite(run, places);
}
