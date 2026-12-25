import type { Brief } from "../types.js";
import { fold } from "./text.js";

const MARKERS = /<\|?(?:im_start|im_end|endoftext|eot_id|start_of_turn|end_of_turn|assistant|user|system)\|?>(?:assistant|user|system)?/g;
const WORK = "(?:version|draft|translation|rewrite|rewritten|revised|summary|e-?mail|letter|text|reply|response|message|report|paragraph|answer|traduction|brouillon|resume|courriel|lettre|texte|reponse|rapport|paragraphe|reformulation|ebauche)";
const LEAD = new RegExp(`^[*_#\\s]*(?:(?:sure|certainly|of course|absolutely|bien sur|certainement|d'accord|avec plaisir)[ !,.:]*)?(?:(?:here(?:'s| is| are)|below is|this is|voici|voila|ci-dessous)\\b[^\\n]{0,80}\\b${WORK}\\b[^\\n]{0,60})?[ ]*[:.!][*_\\s]*$`);
const TAIL = new RegExp(`^[*_(\\s]*(?:(?:let me know|feel free|would you like|do you want|if you(?:'d like| want| need))\\b[^\\n]*\\b(?:adjust|chang|tweak|revis|shorter|longer|tone|another version|translate|expand|refin|modif)|(?:n'hesitez pas|dites-moi|faites-moi savoir|voulez-vous|souhaitez-vous|si vous (?:voulez|souhaitez))\\b[^\\n]*\\b(?:ajust|modifi|version|ton\\b|raccourc|allong|tradui|adapt)|(?:note|remarque|nb|changes made|key changes|modifications apportees|changements)\\b[^\\n]{0,40}:[^\\n]*(?:\\bi (?:have |'ve )?(?:kept|chang|preserv|remov|made|us)|j'ai |$)|(?:i (?:have |'ve )?(?:kept|preserved|rewritten|translated|shortened|simplified)|j'ai (?:conserve|garde|preserve|reformule|traduit|raccourci|simplifie))\\b)`);
const PROTOCOL = /^\s*(?:(?:REPLACE|INSERT|DELETE|CELL)\b[ \t]+[\w\-:!#]+.*|<\/?(?:source|document|passage|output|answer|draft|text)[^>\n]*>)\s*$/gm;

/** The model starts again under its own work: what stands above was already whole. */
const AGAIN = /^[*_#\s]*(?:corrected|(?:corrected|revised) (?:sentence|version|answer|text)|corrections applied|final (?:answer|version)|answer|(?:phrase|texte) (?:corrigee?|revise)|(?:version|reponse) (?:corrigee|finale|revisee)|reponse)[*_\s]*(?:\([^)\n]{0,120}\)[*_\s]*)?:[*_\s]*/;
/** It speaks of its orders, or of the passages as such: « only passage [1] is cited as instructed ». */
const ORDERS = /\b(?:constraints? (?:is |are )?met|as instructed|as requested in the instructions|consignes? respectees?|comme demande dans les consignes)\b|\b(?:documented|stated|mentioned|cited|indique|mentionne|documente)[a-z]* (?:in|dans|by|par) (?:the |le )?passages? \[\d/;

function withoutRestart(text: string, theirs: (part: string) => boolean): string {
  // Alone on the first line it is only a title for what follows.
  const first = text.split("\n", 1)[0];
  if (fold(first).replace(AGAIN, "") === "" && !theirs(first)) text = text.slice(first.length).trim() || text;
  const lines = text.split("\n");
  const at = lines.findIndex((line, i) => i > 0 && AGAIN.test(fold(line)) && !theirs(line));
  const head = at < 0 ? text : lines.slice(0, at).join("\n").trim();
  return head || text;
}

function withoutOrders(text: string, theirs: (part: string) => boolean): string {
  const kept = text.split("\n").map((line) => {
    if (!ORDERS.test(fold(line)) || theirs(line)) return line;
    return line.split(/(?<=[.!?][)*_]*)\s+/).filter((sentence) => !ORDERS.test(fold(sentence))).join(" ");
  }).join("\n").trim();
  return kept || text;
}

/** « Request: move it to Friday », copied from the prompt into the text it is about. */
function withoutRequest(text: string, request: string, theirs: (part: string) => boolean): string {
  const wordsOf = (part: string): string[] => fold(part).match(/[\p{L}\p{N}]+/gu) ?? [];
  const asked = new Set(wordsOf(request));
  const kept = text.split("\n").filter((line) => {
    const label = /^[*_#>\s-]*(?:request|demande)[*_\s]*:/.exec(fold(line));
    if (!label || asked.size < 4 || theirs(line)) return true;
    const said = new Set(wordsOf(line.slice(line.indexOf(":") + 1)));
    return [...asked].filter((word) => said.has(word)).length < asked.size * 0.8;
  }).join("\n").trim();
  return kept || text;
}

const introduces = (line: string): boolean => /[a-z]/.test(line) && LEAD.test(line);

/** What the model says around the work: thinking, markers, « Here is the draft: », offers to change it. */
export function stripLeftovers(draft: string, brief: Brief): string {
  let text = draft.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "").replace(/^[\s\S]*?<\/think>/, "").replace(MARKERS, "").replace(PROTOCOL, "").trim();
  const paragraphs = text.split(/\n{2,}|\n(?=```)/);
  const own = brief.sources.map((s) => fold(s.text));
  /** The person's own text may open or end this way. */
  const theirs = (p: string): boolean => own.some((s) => s.includes(fold(p).trim()));
  const first = text.split("\n", 1)[0];
  if (text.length > first.length && introduces(fold(first).trim()) && !theirs(first)
    && !(brief.task.kind === "translate" && own.some((s) => /(?:^|\n)\s*(?:here|voici|below)/.test(s)))) text = text.slice(first.length).trim();
  const fenced = /^```[\w-]*\n([\s\S]*?)\n?```\s*$/.exec(text);
  if (fenced) text = fenced[1].trim();
  text = withoutRequest(withoutOrders(withoutRestart(text, theirs), theirs), brief.sources.find((s) => s.n === 0)?.text ?? "", theirs);
  for (let i = 0; i < 3 && paragraphs.length > 1; i++) {
    const cut = Math.max(text.lastIndexOf("\n\n"), text.lastIndexOf("\n---"));
    if (cut < 1) break;
    const last = text.slice(cut).replace(/^[\s-]+/, "");
    if (last && (theirs(last) || !TAIL.test(fold(last)))) break;
    text = text.slice(0, cut).trimEnd();
  }
  return text.replace(/\n+-{3,}\s*$/, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n");
}
