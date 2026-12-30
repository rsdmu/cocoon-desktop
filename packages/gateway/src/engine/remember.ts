import { newId } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { askedOf, isOfThem, lastingIn, type Asked } from "../memory/asked.js";
import { isPrivate } from "../memory/private.js";
import { clip } from "./language.js";
import { docSource } from "./material.js";
import type { Run } from "./run.js";
import { isOnWriting } from "../memory/ways.js";
import { SAY, STEP } from "./words.js";

const NAMED = 3;

/** One thing said, and what is left to do: true when nothing is. */
function told(run: Run, sentence: string, rest = ""): boolean {
  run.live.note(sentence);
  if (rest) run.request = rest;
  return !rest;
}

function forget(run: Run, { words, rest }: Extract<Asked, { act: "forget" }>): boolean {
  const { live, input, deps: { memory } } = run;
  // Asked once more: it was deleted the first time, and perhaps given back since.
  const before = live.message.forgotten;
  const lines = before || input.changes ? [] : memory!.matching(words);
  // « Forget the budget »: of the work above, unless a line of the memory speaks of it.
  if (!lines.length && !before && !input.changes && memory!.isInSettings(words)) return told(run, SAY.inWriting(run.locale), rest);
  if (!lines.length && !before) return !rest && !input.changes && isOfThem(words) && told(run, SAY.notInMemory(run.locale));
  const listed = lines.slice(0, NAMED).map(({ text }) => SAY.quoted(run.locale, clip(text, 100))).join(", ");
  if (lines.length > 1) return told(run, SAY.severalInMemory(run.locale, lines.length > NAMED ? `${listed}…` : listed), rest);
  if (!before) live.message.forgotten = memory!.remove(lines[0]!.id);
  live.save();
  if (rest) run.request = rest;
  return !rest;
}

function keep(run: Run, { words, rest }: Extract<Asked, { act: "keep" }>): boolean {
  const { live, deps, session, input } = run;
  if (deps.memory!.isSecret(words)) return told(run, SAY.neverKept(run.locale), rest);
  // Asked once more, or « Change the document »: it was kept the first time, and perhaps taken back since.
  if (!live.message.remembered && !input.changes) {
    try {
      live.message.remembered = deps.memory!.keep({ text: words, session: { id: session.id, title: deps.sessions.get(session.id).title } });
    } catch (error) {
      if (!(error instanceof GatewayError)) throw error;
      return told(run, error.words[run.locale], rest);
    }
    // A name, a signature and a word to use went into the settings: this answer follows them already.
    run.settings = deps.settings.get();
    live.save();
  }
  if (rest) run.request = rest;
  return !rest;
}

/**
 * « Remember that the office closes at 4. Write the sign. »: kept by code, in the person's words, and the request is what
 * is left. True when nothing is. Only what they type at the head of their message: never a file, a page nor an answer.
 */
export function remember(run: Run): boolean {
  const { deps, input, session, device, locale } = run;
  if (!deps.memory || input.command) return false;
  const asked = askedOf(input.text, Boolean(run.doc || input.attachments?.length || input.selection));
  if (!asked) return false;
  const may = deps.memory.open({ sessionId: session.id, device });
  if (may !== "open") {
    if (asked.act === "forget" && (asked.rest || !isOfThem(asked.words))) return false;
    return told(run, SAY.memoryShut[may](locale), asked.act === "keep" ? asked.all : asked.rest);
  }
  if (asked.act === "forget") return forget(run, asked);
  return asked.act === "keep" ? keep(run, asked) : told(run, SAY.notKept[asked.why](locale), asked.rest);
}

/** What was kept a moment ago in this conversation serves what comes next, though the request does not name it. */
export function keptJustNow({ session, live }: Run): string[] {
  const answers = session.messages.filter((message) => message.role === "assistant" && message.id !== live.message.id).slice(-3);
  return [live.message, ...answers.reverse()].flatMap(({ remembered }) => (remembered?.where === "memory" && !remembered.undone ? [remembered.id] : []));
}

function writtenIn({ live: { message }, deps: { docs, sessions }, locale }: Run): string {
  const changes = message.changeSetId ? (sessions.get(message.sessionId).changeSets.find(({ id }) => id === message.changeSetId)?.changes ?? []) : [];
  const made = message.docId && !message.changeSetId ? docSource(docs.get(message.docId), locale).passages : [];
  return [message.text, ...changes.map(({ after }) => after), ...made.map(({ text }) => text)].join("\n");
}

/** At the end of an answer: which facts of the memory stand in it, and what the person may want to keep. */
export function tellOfMemory(run: Run): void {
  const { deps: { memory }, live: { message, closed }, input, session, device, locale } = run;
  if (!memory || closed) return;
  // What was told in this conversation is no news from the memory.
  const told = (run.told ?? []).filter((line) => !run.here?.has(line));
  if (told.length && run.gaveTold) {
    const given = [input.text, ...session.messages.filter(({ id }) => id !== message.id).map(({ text }) => text), ...(run.doc ? docSource(run.doc, locale).passages.map(({ text }) => text) : []), ...(run.read ?? [])].join("\n");
    const used = memory.standing({ told, written: writtenIn(run), given });
    if (used.length) message.used = used;
    // A line on how to write goes with each text: it stands in the list of what was done, not under the answer.
    const followed = run.wrote ? told.filter(isOnWriting) : [];
    if (followed.length) run.live.mark(run.live.step("read", STEP.memory, followed.join(" · ")), "done");
  }
  if (input.command || input.changes || message.remembered || session.messages.some(({ offer }) => offer)) return;
  const words = lastingIn(input.text);
  if (!words || isPrivate(words) || memory.isSecret(words) || memory.open({ sessionId: session.id, device }) !== "open" || !memory.mayOffer(words)) return;
  message.offer = { id: newId("of"), text: SAY.offerToKeep(locale, words) };
}
