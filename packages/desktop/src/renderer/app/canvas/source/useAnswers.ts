import { useMemo, useRef } from "react";
import type { CanvasDoc, FieldBox, FormField } from "@cocoon/shared";
import { fold, type Hit } from "./find.js";
import type { Box } from "./marks.js";

interface Place { start: number; end: number; box: FieldBox }

export interface Answers {
  /** The words of the page, then what its fields hold, a line each. */
  after: (page: number, words: string) => string;
  /** The field that holds this hit. Nothing when it stands in the words of the page itself. */
  at: (hit: Hit) => Box | null;
  /** A source quotes an answer with what was asked: « Name: Marie Roy ». */
  quoted: (page: number, excerpt: string) => Hit | null;
}

const boxOf = ({ options, value, boxes, box }: FormField): FieldBox => boxes?.[options?.indexOf(value) ?? -1] ?? box;

/** All that is written in the fields: it changes with each of them. */
export const writtenIn = ({ content }: CanvasDoc): string =>
  content.kind === "source" ? JSON.stringify(content.fields?.map((field) => field.value)) ?? "" : "";

/** What was written in the fields of a PDF is not in its words: it is added to them, for the search and for the sources. */
export function useAnswers(doc: CanvasDoc): Answers {
  const fields = useRef<FormField[]>([]);
  // Read when one searches: a letter typed in a field must not start the search again and move the page.
  fields.current = (doc.content.kind === "source" && doc.content.fields) || [];
  return useMemo(() => {
    const places = new Map<number, Place[]>();
    return {
      after: (page, words) => {
        let text = words;
        const here: Place[] = [];
        for (const field of fields.current) {
          if (field.page !== page || field.type === "check" || !field.value.trim()) continue;
          const start = text.length + 1;
          text += `\n${field.value}`;
          here.push({ start, end: text.length, box: boxOf(field) });
        }
        places.set(page, here);
        return text;
      },
      at: ({ page, start }) => {
        const place = places.get(page)?.find((one) => start >= one.start && start < one.end);
        if (!place) return null;
        const [left, top, width, height] = place.box.map((part) => part * 100);
        return { left, top, width, height };
      },
      quoted: (page, excerpt) => {
        const said = fold(excerpt, true).text;
        const held = (field: FormField) => fold(field.value, true).text;
        const [best] = fields.current
          .filter((field) => field.page === page && field.type !== "check" && held(field).length > 2 && said.includes(held(field)))
          .sort((a, b) => held(b).length - held(a).length);
        const place = best && places.get(page)?.find((one) => one.box === boxOf(best));
        return place ? { page, start: place.start, end: place.end } : null;
      },
    };
  }, []);
}
