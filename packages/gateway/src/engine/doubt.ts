import { sureOf } from "@cocoon/harness";
import type { CanvasDoc } from "@cocoon/shared";
import { doubtOf, type IntentInput, type Job } from "./intent.js";
import { clip } from "./language.js";
import { docSource } from "./material.js";
import { check, orStop, type Run } from "./run.js";

const THING: Partial<Record<CanvasDoc["content"]["kind"], string>> = { sheet: "spreadsheet", text: "text", email: "email draft", slides: "slide deck" };
/** Enough to see what the document is about; more would be read before the first word of every answer. */
const SHOWN = 400;
const SURE = 0.5;

function questionOf(doc: Pick<CanvasDoc, "title" | "content">, open: string, request: string): string {
  const thing = THING[doc.content.kind] ?? "document";
  return `A person has this ${thing} open, “${doc.title}”:\n<<<\n${clip(open, SHOWN)}\n>>>\n\nThey write to their assistant: “${clip(request, 600)}”\n\nDoes the ${thing} itself have to become different? Say no if they want to be told something, want the program to do something else, or only talk.`;
}

/** The change that a request without a known verb asks for, by the model's word; null when it wants an answer. */
export async function asksForChange(run: Run, input: IntentInput): Promise<Job | null> {
  if (!run.doc) return null;
  const open = docSource(run.doc, run.locale).passages.map((p) => p.text).join("\n");
  const maybe = doubtOf("answer", input, open);
  const model = maybe && (await orStop(run.signal, run.deps.model.local?.(run.signal) ?? Promise.resolve(null)));
  if (!model) return null;
  const sure = await orStop(run.signal, sureOf(model, questionOf(run.doc, open, input.text), run.signal));
  check(run);
  return sure > SURE ? maybe : null;
}
