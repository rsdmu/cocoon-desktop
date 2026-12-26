import type { Block, Change } from "@cocoon/shared";
import { applyChange, byId, findTarget, insertBlocks, type Aliases, type Outcome, type Tables } from "./applyChange.js";
import { documentTitle, supports, type OfficeApi, type WordApi, type WordContext } from "./office.js";
import { readDocument, type Abilities } from "./readDoc.js";
import { createTurns } from "./turns.js";

export interface WordText {
  title: string;
  blocks: Block[];
  cut: boolean;
}

export interface WordSelection {
  blockIds: string[];
  text: string;
}

/** The pane's only way to the document. One act at a time, in the order they were asked. */
export interface Bridge {
  /** Accepted changes show as tracked changes in Word. */
  tracks: boolean;
  read(untitled: string): Promise<WordText>;
  /** The ids Cocoon kept for the blocks it was sent, in the same order. */
  learn(sent: readonly Block[], kept: readonly Block[]): void;
  /** `changed` can be called when nothing changed: compare before sending. */
  watch(changed: () => void, selected: (selection: WordSelection | null) => void): () => void;
  apply(change: Change, all: readonly Change[]): Promise<Outcome>;
  /** False when the place is no longer there. */
  goTo(change: Change): Promise<boolean>;
  insert(blocks: readonly Block[]): Promise<number>;
}

const SELECTION_REST_MS = 200;
const MAX_SELECTION = 20_000;

export function createBridge(office: OfficeApi, word: WordApi): Bridge {
  const can: Abilities = { ids: supports(office, "1.6"), review: supports(office, "1.4") };
  const aliases: Aliases = new Map();
  /** What each paragraph of Word belongs to, from the last reading: a cell belongs to its table. */
  let blockOf = new Map<string, string>();
  let byText = new Map<string, string>();
  let tables: Tables = new Map();
  const turns = createTurns();
  const run = <T,>(act: (context: WordContext) => Promise<T>): Promise<T> => turns(() => word.run(act));

  /** Every write is a tracked change; the person's own setting comes back whatever happens. */
  function write<T>(act: (context: WordContext) => Promise<T>): Promise<T> {
    return run(async (context) => {
      if (!can.review) return act(context);
      const { document } = context;
      document.load("changeTrackingMode");
      await context.sync();
      const before = document.changeTrackingMode;
      document.changeTrackingMode = "TrackAll";
      await context.sync();
      try {
        return await act(context);
      } finally {
        document.changeTrackingMode = before;
        await context.sync();
      }
    });
  }

  function readSelection(): Promise<WordSelection | null> {
    return run(async (context) => {
      const range = context.document.getSelection();
      range.load("text");
      range.paragraphs.load(can.ids ? "text,uniqueLocalId" : "text");
      await context.sync();
      const text = range.text.trim().slice(0, MAX_SELECTION);
      if (!text) return null;
      const kept = new Map([...aliases].map(([cocoon, real]) => [real, cocoon]));
      const ids = range.paragraphs.items.map((one) => (can.ids ? blockOf.get(one.uniqueLocalId) : byText.get(one.text.trim())));
      return { text, blockIds: [...new Set(ids.flatMap((id) => (id === undefined ? [] : (kept.get(id) ?? id))))] };
    });
  }

  return {
    tracks: can.review,

    read: (untitled) =>
      run(async (context) => {
        const { places, cut } = await readDocument(context, can);
        blockOf = new Map(places.flatMap((place) => place.keys.map((key) => [key, place.block.id] as const)));
        byText = new Map(places.map((place) => [place.text.trim(), place.block.id]));
        tables = new Map(places.flatMap(({ table, block }) => (table ? [[block.id, block] as const] : [])));
        return { title: documentTitle(office, untitled), blocks: places.map((place) => place.block), cut };
      }),

    learn(sent, kept) {
      if (sent.length !== kept.length) return;
      sent.forEach(({ id }, i) => {
        if (kept[i].id === id) aliases.delete(id);
        else aliases.set(kept[i].id, id);
      });
    },

    watch(changed, selected) {
      let live = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      office.context.document.addHandlerAsync(office.EventType.DocumentSelectionChanged, () => {
        if (!live) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          // The cursor also moves when the person writes: the only sign of a change before WordApi 1.6.
          changed();
          readSelection().then((selection) => live && selected(selection), () => live && selected(null));
        }, SELECTION_REST_MS);
      });
      if (can.ids) {
        const tell = async () => {
          if (live) changed();
        };
        void run(async (context) => {
          context.document.onParagraphAdded.add(tell);
          context.document.onParagraphChanged.add(tell);
          context.document.onParagraphDeleted.add(tell);
          await context.sync();
        }).catch(() => undefined);
      }
      return () => {
        live = false;
        clearTimeout(timer);
      };
    },

    apply: (change, all) => write((context) => applyChange(context, change, all, can, aliases, tables)),

    goTo: (change) =>
      run(async (context) => {
        const { op } = change;
        const { places } = await readDocument(context, can);
        const inserts = op.op === "insert_block";
        const place = !inserts ? findTarget(places, change, aliases) : op.afterId === null ? places[0] : byId(places, op.afterId, aliases);
        if (!place) return false;
        (place.table ?? place.paragraph).select(!inserts ? "Select" : op.afterId === null ? "Start" : "End");
        await context.sync();
        return true;
      }),

    insert: (blocks) => write((context) => insertBlocks(context, blocks, can)),
  };
}
