import { isClosing, isGreeting } from "@cocoon/harness";
import type { ChatMessage, LocaleCode } from "@cocoon/shared";
import { subjectsOf } from "../memory/choice.js";
import { askedBefore, findBefore, type Exchange } from "../memory/past.js";
import { passagesOf, rank, type Passage, type Source } from "./context.js";
import { fold, keywords } from "./language.js";
import { docSource } from "./material.js";
import type { Run } from "./run.js";
import { SAY, STEP } from "./words.js";

/** Of one answer or one work of before: the pieces closest to the request. */
const PIECES = 3;
const GREETS = /^\s*(?:hello|hi|hey|dear|good (?:morning|afternoon|evening)|bonjour|bonsoir|salut|chère?s?|cher)\b/i;

/** « December 12 », and the year when it is not this one. */
function dayOf(at: string, locale: LocaleCode): string {
  const day = new Date(at);
  return new Intl.DateTimeFormat(locale === "fr" ? "fr-CA" : "en-CA", { day: "numeric", month: "long", ...(day.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) }).format(day);
}

/** « Best, », « Dear Ana, » when Ana was named in the request, a title that only names what was asked: given as a passage, each would be told as a fact. */
function telling(text: string, asked: string): string {
  const known = new Set(keywords(asked));
  const isTitle = (line: string): boolean => !/[.!?:\d]/.test(line) && line.trim().split(/\s+/).length <= 8;
  // « Dear Mr. Okafor, » may be the only place that says to whom one wrote.
  const saysNothing = (line: string): boolean => isClosing(line) || ((isGreeting(line) || isTitle(line)) && keywords(line.replace(GREETS, "")).every((word) => known.has(word)));
  const lines = text.split("\n").filter((line) => !line.trim() || !saysNothing(line));
  return lines.some((line) => line.trim()) ? lines.join("\n") : text;
}

/** Who said it stands before the words: what Cocoon answered is no fact of the person. */
function passagesFrom(run: Run, { conversation, asked, answers }: Exchange): Passage[] {
  const { locale, request, deps: { docs } } = run;
  const day = dayOf(asked.createdAt, locale);
  const said = (text: string, message: ChatMessage, who: string): Passage[] => {
    const base = { sourcePath: `conversation:${conversation.id}/${message.id}`, fileName: conversation.title };
    const pieces = passagesOf(text, base, () => day);
    const scores = rank(pieces.map((piece) => piece.text), request);
    const best = pieces.map((_, i) => i).sort((a, b) => scores[b]! - scores[a]! || a - b).slice(0, PIECES).sort((a, b) => a - b);
    return best.map((i) => ({ text: `${who} ${pieces[i]!.text}`, head: who, citation: pieces[i]!.citation }));
  };
  return [
    ...said(asked.text, asked, SAY.askedThen(locale, day)),
    ...answers.flatMap((answer) => {
      const own = said(answer.text.replace(/ ?\[\d+\]/g, ""), answer, SAY.answeredThen(locale, day));
      try {
        const work = answer.docId && docs.get(answer.docId);
        // « I drafted the email. Nothing is sent until you say so. »: the work itself says more.
        return work ? said(telling(docSource(work, locale).passages.map(({ text }) => text).join("\n\n"), asked.text), answer, SAY.writtenThen(locale, work.title, day)) : own;
      } catch {
        // The work was deleted since: what was said of it stays.
        return own;
      }
    }),
  ];
}

/** What the model has of this conversation already: three exchanges, then this request and the answer that begins. */
function lastOf(messages: readonly ChatMessage[]): ChatMessage[] {
  const asked = messages.filter(({ role }) => role === "user");
  return messages.slice(messages.indexOf(asked[Math.max(0, asked.length - 4)]!));
}

/** What was spoken of here. Asked about before, a thing is not here yet: it is looked for again. */
function hereIn(recent: ChatMessage[]): string[] {
  let looked = false;
  return recent.filter(({ role, text }) => !(looked = role === "user" ? askedBefore(text, false) !== null : looked)).map(({ text }) => text);
}

/**
 * « What did we say about the deposit? »: the sources are the conversations of before, or a sentence says why there are
 * none. Null when it asks nothing of the kind, or when what it speaks of is here: then all goes on as for any question.
 */
export function lookBefore(run: Run): Source[] | string | null {
  const { deps: { memory, sessions }, session, device, input, locale, live } = run;
  if (!memory || input.attachments?.length || input.selection?.text.trim() || input.shortcut || input.command) return null;
  const asked = askedBefore(run.request, run.doc !== null || session.messages.some(({ attachments }) => attachments?.length));
  if (!asked) return null;
  const recent = lastOf(session.messages);
  const here = [...hereIn(recent), ...(run.doc ? docSource(run.doc, locale).passages.map(({ text }) => text) : [])];
  // A file given a moment ago is what « what did we decide » speaks of, whatever its text holds.
  if (!asked.sure && ((here.length && asked.ofAnswer) || recent.some(({ attachments }) => attachments.length) || subjectsOf(asked.topics).some((speaks) => speaks(fold(here.join("\n")))))) return null;
  const nothing = (sentence: string): string | null => (asked.ours && (asked.sure || !here.length) ? sentence : null);
  const may = memory.open({ sessionId: session.id, device });
  // A phone was given one conversation, not the others.
  if (device.kind === "phone") return nothing(SAY.beforeShut.phone(locale));
  if (may !== "open") return nothing(SAY.beforeShut[may](locale));
  const step = live.step("search", STEP.before);
  const found = findBefore(asked, sessions.remembered(), ({ id }) => recent.some((message) => message.id === id));
  live.mark(step, "done");
  if (!found.length) return nothing(SAY.notSaid(locale));
  const byConversation = new Map<string, Source>();
  for (const one of found) {
    const source = byConversation.get(one.conversation.id) ?? { name: one.conversation.title, passages: [] };
    source.passages.push(...passagesFrom(run, one));
    byConversation.set(one.conversation.id, source);
  }
  return [...byConversation.values()];
}
