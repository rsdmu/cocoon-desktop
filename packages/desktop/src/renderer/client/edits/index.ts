import type { CanvasDoc, DocOp } from "@cocoon/shared";
import { toast } from "@cocoon/kit";
import { putDoc } from "../reduce.js";
import { asClientError, clientWords, localeNow, toastError } from "../say.js";
import { getState, update } from "../state.js";
import type { CocoonClient, Step } from "../types.js";
import { EditLine, type LineEvents } from "./line.js";
import { applyToDoc, coalesce, forced, wordsOf } from "./ops.js";

const show = (doc: CanvasDoc): void => update((state) => putDoc(state, doc));

/** Same words: only where it is saved can have moved, or whether the disk took it. The content keeps its identity, so no editor is drawn again. */
function withFacts(held: CanvasDoc, doc: CanvasDoc): CanvasDoc {
  const { savedRevision, savedPath, sourcePath, origin, canUndo, canRedo, unwritten } = doc;
  const facts = { savedRevision, savedPath, sourcePath, origin, canUndo, canRedo, unwritten };
  const moved = (Object.keys(facts) as Array<keyof typeof facts>).some((key) => held[key] !== facts[key]);
  return moved ? { ...held, ...facts } : held;
}

/** The documents of the page: what comes from the gateway, and what the person writes over it. */
export function createEdits(client: CocoonClient) {
  const lines = new Map<string, EditLine>();
  /** The page is going away: an editor can still give its last words, and no timer will run after them. */
  let leaving = false;

  const giveBack = (docId: string, lost: DocOp[], was: CanvasDoc): void => {
    const locale = localeNow();
    const written = lost.filter((op) => wordsOf(op) !== "");
    const restore = () => {
      const now = getState().docs[docId];
      const ops = now ? written.reduce(coalesce, [] as DocOp[]).map((op) => forced(op, now, was)).filter((op) => op !== null) : [];
      if (ops.length) void edit(docId, ops);
    };
    toast({
      text: clientWords.conflict[locale],
      tone: "warning",
      stay: written.length > 0,
      act: written.length ? { label: clientWords.restore[locale], onPress: restore } : undefined,
    });
  };

  const lineOf = (doc: CanvasDoc): EditLine => {
    const held = lines.get(doc.id);
    if (held) return held;
    const events: LineEvents = {
      show,
      lost: giveBack,
      failed: toastError,
      empty: (line) => void (lines.get(doc.id) === line && lines.delete(doc.id)),
    };
    const line = new EditLine(doc, client, events);
    lines.set(doc.id, line);
    return line;
  };

  function edit(docId: string, ops: DocOp[], step: Step = false): Promise<CanvasDoc> {
    const doc = getState().docs[docId];
    if (doc && !ops.length) return Promise.resolve(doc);
    let landed: Promise<CanvasDoc>;
    try {
      if (!doc) throw new Error(`No document ${docId}`);
      // Refused before anything is queued when an op makes no sense on what is shown.
      applyToDoc(doc, ops);
      const line = lineOf(doc);
      landed = line.add(ops, step);
      if (leaving) void line.hurry(true);
    } catch (error) {
      toastError(error);
      landed = Promise.reject(asClientError(error));
    }
    // Most callers do not wait for it; the toast has already said a failure.
    landed.catch(() => undefined);
    return landed;
  }

  const hurry = (): void => {
    for (const line of [...lines.values()]) void line.hurry(leaving);
  };

  return {
    edit,
    /** A document read, answered or received by an event. */
    receive(doc: CanvasDoc): void {
      const line = lines.get(doc.id);
      if (line) return line.receive(doc);
      const held = getState().docs[doc.id];
      if (!held || doc.revision > held.revision) show(doc);
      else if (doc.revision === held.revision && withFacts(held, doc) !== held) show(withFacts(held, doc));
    },
    /** Before saving, undoing or asking: what is typed must be there. */
    drain: async (docId: string): Promise<void> => lines.get(docId)?.drain(),
    /** Something written here has not landed yet. */
    waits: (docId: string): boolean => lines.has(docId),
    /** The link is back: do not wait for the timers. */
    hurry,
    leave(gone: boolean): void {
      leaving = gone;
      if (gone) hurry();
    },
    close(): void {
      for (const line of lines.values()) line.close();
      lines.clear();
    },
  };
}

export type Edits = ReturnType<typeof createEdits>;
