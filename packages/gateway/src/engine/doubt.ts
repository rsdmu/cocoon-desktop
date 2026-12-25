import { leaning } from "@cocoon/harness";
import type { CanvasDoc } from "@cocoon/shared";
import { doubtOf, type IntentInput, type Job } from "./intent.js";
import { clip } from "./language.js";
import { docSource } from "./material.js";
import { check, orStop, type Run } from "./run.js";
import { changesWording } from "./wording.js";

type Kind = CanvasDoc["content"]["kind"];
const THING: Partial<Record<Kind, string>> = { sheet: "spreadsheet", text: "text", email: "email draft", slides: "slide deck" };
/** Shown to the model before the real one: without them it takes half of the orders for talk. */
const SHOWN: readonly [Kind, string, "change" | "reply"][] = [
  ["email", "sound less angry", "change"],
  ["sheet", "how many boxes are left?", "reply"],
  ["text", "la réunion est à 15 h, pas à 14 h", "change"],
  ["slides", "go to full screen", "reply"],
  ["text", "mets ça au passé", "change"],
  ["text", "convince me this is a good idea", "reply"],
  ["email", "what a day, my car broke down again", "reply"],
  ["sheet", "colour the late ones", "change"],
  ["email", "dis-lui bonjour de ma part", "change"],
  ["sheet", "imagine que je perds mon emploi, combien de mois je tiens ?", "reply"],
];
const one = (kind: Kind, text: string, answer: string): string => `Open: ${THING[kind] ?? "document"}. Message: “${text}”\nAnswer${answer}`;
const EXAMPLES = SHOWN.map(([kind, text, answer]) => one(kind, text, `: ${answer}`)).join("\n\n");
/** A change is only proposed, but it takes the place of the answer: the model must lean well to that side. */
const SURE = 0.7;
/**
 * The smallest model says « reply » to everything, right or wrong, and the medium one cannot answer in one word
 * before it has thought: with them a doubt gives an answer. « What a day » must not rewrite a letter.
 */
const CAN_TELL: ReadonlySet<string> = new Set(["qwen4"]);

/**
 * The change that a request without a known verb asks for, by the model's word; null when it wants an answer.
 * An answer given in doubt lets the person say that it was a change.
 */
export async function asksForChange(run: Run, input: IntentInput): Promise<Job | null> {
  if (!run.doc) return null;
  const open = docSource(run.doc, run.locale).passages.map((p) => p.text).join("\n");
  const { kind } = run.doc.content;
  if ((kind === "text" || kind === "email") && !input.shortcut && changesWording(input.text, open)) return "edit_text";
  const maybe = doubtOf("answer", input, open);
  const model = maybe && (await orStop(run.signal, run.deps.model.local?.(run.signal) ?? Promise.resolve(null)));
  run.mayChange = maybe !== null;
  if (!model || !CAN_TELL.has(model.profile.family)) return null;
  const question = `A person has a document open and writes a message to their assistant. Either the assistant must change the open document, or it must only reply.\n\n${EXAMPLES}\n\n${one(run.doc.content.kind, clip(input.text, 600), " with change or reply:")}`;
  // A question that fails costs the person nothing: they get the answer.
  const sure = await orStop(run.signal, leaning(model, question, ["change", "reply"], run.signal).catch(() => 0));
  check(run);
  run.mayChange = sure <= SURE;
  return run.mayChange ? null : maybe;
}
