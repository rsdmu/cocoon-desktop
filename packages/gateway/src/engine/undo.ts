import { commandIn } from "./orders.js";
import type { Run } from "./run.js";
import { SAY } from "./words.js";

const BACK = /^(?:undo|revert|restore|cancel|roll ?back|(?:go|come|switch|change) back|(?:put|take|bring) \w+ back|return|annule|defai[st]|revien|retourne|remet|restaure)/;
const AGAIN = /^(?:redo|retabli[rst])/;

/**
 * « Undo that », « annule la dernière modification »: done by code, as the button does it. A model can only
 * say that it did. True when it was such a request, and it is answered.
 */
export function stepBack({ input, doc, device, deps: { docs }, session, live, locale }: Run): boolean {
  const command = commandIn(input.text) ?? "";
  const way = BACK.test(command) ? "undo" : AGAIN.test(command) ? "redo" : null;
  if (!way || !doc || !device.scope.canEdit) return false;
  const asked = /\b(?:two|deux)\b/.test(command) ? 2 : Number(/\b\d+\b/.exec(command)?.[0] ?? 1);
  const at = session.messages.findIndex((m) => m.id === live.message.id);
  const last = session.messages.slice(0, at).findLast((m) => m.role === "assistant");
  const waiting = docs.changeSets(doc.id).find((set) => set.id === last?.changeSetId && set.changes.some((change) => change.status === "pending"));
  if (way === "undo" && waiting) {
    docs.settle(doc.id, waiting.id, { reject: "all" }, device.id);
    live.say(SAY.withdrawn(locale));
    return true;
  }
  let done = 0;
  for (let { revision } = doc; done < asked; done += 1) {
    const next = docs[way](doc.id, device.id).revision;
    if (next === revision) break;
    revision = next;
  }
  live.say(done ? SAY[way](locale, String(done)) : SAY.nothingBack(locale));
  return true;
}
