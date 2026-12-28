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

/** Everything that a page asks under one name: on paper, nothing tells these places apart. */
interface Place {
  page: number;
  name: string;
  fields: Field[];
}

/** `whose` says whose phone it is. A page that asks for a city under two titles gets « City (Mailing address) ». */
function placesOf(fields: readonly Field[], whose: (field: Field) => string): Place[] {
  const group = (all: readonly Field[], nameOf: (field: Field) => string): Place[] => {
    const places = new Map<string, Place>();
    for (const field of all) {
      const [page, name] = [field.pdf!.page, nameOf(field)];
      const key = `${page} ${name.toLowerCase()}`;
      const place = places.get(key) ?? { page, name, fields: [] };
      place.fields.push(field);
      places.set(key, place);
    }
    return [...places.values()];
  };
  return group(fields, (field) => clip(field.label, 80).replace(/[:.;\s]+$/, "") + whose(field)).flatMap((place) => {
    const titles = new Set(place.fields.map(({ part }) => part));
    return titles.size > 1 ? group(place.fields, (field) => (field.part && !whose(field) ? `${place.name} (${clip(field.part, 40)})` : place.name)) : [place];
  });
}

/** « - Phone: 418 555-0123 [1] », under the number of its page. Gives back what was asked and is not answered there. */
export function sayWhatToWrite(run: Run, fields: readonly Field[], found: ReadonlyMap<Field, Found>, whose: (field: Field) => string): Field[] {
  const sources: Citation[] = [];
  const numberOf = (source: Citation): number => {
    const at = sources.findIndex((one) => one.sourcePath === source.sourcePath && one.excerpt === source.excerpt);
    return at >= 0 ? at + 1 : sources.push(source);
  };
  const pages = new Map<number, string[]>();
  const left: Field[] = [];
  for (const { page, name, fields: asked } of placesOf(fields, whose)) {
    const answers = asked.flatMap((field) => found.get(field) ?? []);
    if (!answers.length) {
      left.push(...asked);
      continue;
    }
    const values = [...new Set(answers.map(({ value }) => value.replace(/\s*\n\s*/g, ", ")))].join(" / ");
    const marks = [...new Set(answers.flatMap((one) => one.sources.map(numberOf)))].map((n) => ` [${n}]`).join("");
    pages.set(page, [...(pages.get(page) ?? []), `- ${name}${run.locale === "fr" ? "\u00a0:" : ":"} ${values}${marks}${asked.length > 1 ? ` ${SAY.askedAgain(run.locale)}` : ""}`]);
  }
  const lists = [...pages].sort(([a], [b]) => a - b).map(([page, lines]) => `**Page ${page}**\n${lines.join("\n")}`);
  if (lists.length) run.live.say([SAY.onlyPrinted(run.locale), ...lists].join("\n\n"));
  cite(run, sources);
  return left;
}
