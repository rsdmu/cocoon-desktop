import type { OfficeApi, WordApi } from "../office.js";

/**
 * A small Word, for tests and for the harness: paragraphs, tables, tracked changes, selection.
 * It is as strict as the real one on two points where mistakes hide: a property that was not
 * loaded and synced throws, and `text` still holds what a tracked change struck out.
 */
export interface FakeChar {
  c: string;
  mark?: "ins" | "del";
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface FakeParagraph {
  kind: "p";
  id: string;
  style: string;
  align: string;
  list?: { level: number; listString: string };
  chars: FakeChar[];
  /** Struck out whole by a tracked deletion. */
  gone?: boolean;
}

export interface FakeTable {
  kind: "t";
  id: string;
  values: string[][];
  gone?: boolean;
}

export type FakeItem = FakeParagraph | FakeTable;

export interface FakeOptions {
  /** The newest WordApi set it supports. */
  api?: "1.2" | "1.3" | "1.4" | "1.6";
  host?: string | null;
  language?: string;
  dark?: boolean;
  url?: string;
  tracking?: "Off" | "TrackAll";
}

let count = 0;
const nextId = () => `P${(count += 1).toString(16).padStart(7, "0")}`;

export function p(text: string, style = "Normal", more: { list?: FakeParagraph["list"]; bold?: string } = {}): FakeParagraph {
  const chars: FakeChar[] = [...text].map((c) => ({ c }));
  const at = more.bold ? text.indexOf(more.bold) : -1;
  if (more.bold && at >= 0) for (const one of chars.slice(at, at + more.bold.length)) one.bold = true;
  return { kind: "p", id: nextId(), style, align: "Left", chars, ...(more.list ? { list: more.list } : {}) };
}

export const t = (values: string[][]): FakeTable => ({ kind: "t", id: nextId(), values: values.map((row) => [...row]) });

const wordsOf = (chars: readonly FakeChar[]) => chars.map((one) => one.c).join("");
export const currentText = (item: FakeParagraph): string => (item.gone ? "" : wordsOf(item.chars.filter((one) => one.mark !== "del")));

type Getters = Record<string, () => unknown>;

export function createFakeWord(items: FakeItem[], options: FakeOptions = {}) {
  const { api = "1.6", host = "Word", language = "en-CA", dark, url = "/Users/someone/Documents/Lease%20letter.docx" } = options;
  const doc = {
    items,
    tracking: options.tracking ?? ("Off" as "Off" | "TrackAll" | "TrackMineOnly"),
    title: "",
    selection: null as { chars: FakeChar[]; items: FakeItem[] } | null,
  };
  const undo: string[] = [];
  const settings: Record<string, unknown> = {};
  const selectionHandlers: Array<() => void> = [];
  const paragraphHandlers: Array<() => Promise<void>> = [];
  const listeners = new Set<() => void>();
  let failNext = 0;
  const supported = (version: string) => Number(version.split(".")[1]) <= Number(api.split(".")[1]);
  const need = (version: string, what: string) => {
    if (!supported(version)) throw new Error(`ApiNotFound: ${what} needs WordApi ${version}`);
  };

  function moved(): void {
    listeners.forEach((act) => act());
    paragraphHandlers.forEach((act) => void act());
  }

  function run<T>(act: (context: never) => Promise<T>): Promise<T> {
    if (failNext > 0) {
      failNext -= 1;
      return Promise.reject(new Error("GeneralException"));
    }
    const before = JSON.stringify(doc.items);
    /** Loaded now, seen after the next sync, as in Word. */
    let waiting: Array<() => void> = [];

    function proxy(getters: Getters, methods: Record<string, unknown>, setters: Record<string, (value: never) => void> = {}) {
      const seen = new Map<string, unknown>();
      const self: Record<string, unknown> = { ...methods };
      const reach = (path: string[], of: Record<string, unknown>) => {
        const [first, ...rest] = path;
        if (rest.length) {
          const inner = of[first] as { load?: (what: string) => void } | undefined;
          if (!inner?.load) throw new Error(`Cannot load ${path.join("/")}`);
          inner.load(rest.join("/"));
          return;
        }
        if (!getters[first]) throw new Error(`InvalidArgument: load("${first}")`);
        const value = getters[first]();
        waiting.push(() => seen.set(first, value));
      };
      self.load = (what: string | { select: string }) =>
        (typeof what === "string" ? what : what.select).split(",").forEach((path) => reach(path.trim().split("/"), self));
      for (const name of new Set([...Object.keys(getters), ...Object.keys(setters)])) {
        Object.defineProperty(self, name, {
          enumerable: false,
          get() {
            if (!seen.has(name)) throw new Error(`PropertyNotLoaded: ${name}`);
            return seen.get(name);
          },
          set(value: never) {
            if (!setters[name]) throw new Error(`Read only: ${name}`);
            setters[name](value);
            if (seen.has(name)) seen.set(name, value);
          },
        });
      }
      return self;
    }

    function collection(list: () => Record<string, unknown>[]) {
      const self = {
        shown: null as unknown[] | null,
        get items() {
          if (!self.shown) throw new Error("PropertyNotLoaded: items");
          return self.shown;
        },
        load(what: string | { select: string; top?: number }) {
          const all = list().slice(0, typeof what === "object" ? (what.top ?? Infinity) : Infinity);
          all.forEach((one) => (one.load as (w: unknown) => void)(what));
          waiting.push(() => (self.shown = all));
        },
      };
      return self;
    }

    const later = (read: () => string) => {
      const value = read();
      const self = {
        shown: null as string | null,
        get value() {
          if (self.shown === null) throw new Error("ValueNotLoaded");
          return self.shown;
        },
      };
      waiting.push(() => (self.shown = value));
      return self;
    };

    const uniform = (chars: FakeChar[], key: "bold" | "italic" | "underline") => {
      const on = chars.filter((one) => one[key]).length;
      return on === 0 ? false : on === chars.length ? true : null;
    };
    const fontOf = (chars: () => FakeChar[]) =>
      proxy(
        {
          bold: () => uniform(chars(), "bold"),
          italic: () => uniform(chars(), "italic"),
          underline: () => ({ false: "None", true: "Single", null: "Mixed" })[String(uniform(chars(), "underline"))],
        },
        {},
        {
          bold: (value: boolean) => chars().forEach((one) => (one.bold = value)),
          italic: (value: boolean) => chars().forEach((one) => (one.italic = value)),
          underline: (value: string) => chars().forEach((one) => (one.underline = value !== "None")),
        },
      );

    /** Puts words at a place; with tracking, what was there is struck out and stays. */
    function put(owner: FakeParagraph, chars: FakeChar[], text: string, where: string): FakeChar[] {
      const track = doc.tracking !== "Off";
      const like = chars[0];
      const fresh: FakeChar[] = [...text].map((c) => ({
        c,
        ...(like?.bold ? { bold: true } : {}),
        ...(like?.italic ? { italic: true } : {}),
        ...(track ? { mark: "ins" as const } : {}),
      }));
      const first = chars.length ? owner.chars.indexOf(chars[0]) : 0;
      const end = chars.length ? owner.chars.indexOf(chars[chars.length - 1]) + 1 : owner.chars.length;
      if (where === "Start") owner.chars.splice(first, 0, ...fresh);
      else if (where === "End") owner.chars.splice(end, 0, ...fresh);
      else {
        owner.chars.splice(end, 0, ...fresh);
        strike(owner, chars);
      }
      return fresh;
    }
    function strike(owner: FakeParagraph, chars: FakeChar[]): void {
      const track = doc.tracking !== "Off";
      const gone = new Set(chars);
      owner.chars = owner.chars.filter((one) => {
        if (!gone.has(one)) return true;
        if (!track || one.mark === "ins") return false;
        one.mark = "del";
        return true;
      });
    }

    function rangeOf(owner: FakeParagraph, chars: FakeChar[]): Record<string, unknown> {
      return proxy({ text: () => wordsOf(chars) }, {
        owner,
        chars,
        font: fontOf(() => chars),
        insertText: (text: string, where: string) => rangeOf(owner, put(owner, chars, text, where)),
        expandTo: (other: { chars: FakeChar[] }) =>
          rangeOf(owner, owner.chars.slice(owner.chars.indexOf(chars[0]), owner.chars.indexOf(other.chars[other.chars.length - 1]) + 1)),
        delete: () => strike(owner, chars),
        select: () => choose({ chars, items: [owner] }),
        getReviewedText: () => {
          need("1.4", "getReviewedText");
          return later(() => wordsOf(chars.filter((one) => one.mark !== "del")));
        },
      });
    }

    const place = (item: FakeItem, fresh: FakeItem, where: string) => {
      doc.items.splice(doc.items.indexOf(item) + (where === "After" ? 1 : 0), 0, fresh);
    };
    const newParagraph = (text: string, like?: FakeParagraph): FakeParagraph => {
      const fresh = p(text, like?.style ?? "Normal", like?.list ? { list: like.list } : {});
      if (doc.tracking !== "Off") fresh.chars.forEach((one) => (one.mark = "ins"));
      return fresh;
    };
    const remove = (item: FakeItem) => {
      if (doc.tracking !== "Off" && item.kind === "p") {
        strike(item, [...item.chars]);
        item.gone = true;
      } else doc.items.splice(doc.items.indexOf(item), 1);
    };

    function paragraphOf(item: FakeParagraph): Record<string, unknown> {
      return proxy(
        {
          text: () => wordsOf(item.chars),
          style: () => item.style,
          styleBuiltIn: () => item.style,
          alignment: () => item.align,
          isListItem: () => Boolean(item.list),
          tableNestingLevel: () => 0,
          uniqueLocalId: () => {
            need("1.6", "uniqueLocalId");
            return item.id;
          },
        },
        {
          font: fontOf(() => item.chars),
          listItemOrNullObject: Object.assign(
            proxy({ level: () => item.list?.level, listString: () => item.list?.listString }, {}),
            { isNullObject: !item.list },
          ),
          parentTableOrNullObject: { isNullObject: true, load: () => undefined },
          getTextRanges: ([mark]: string[]) =>
            collection(() => {
              const out: Record<string, unknown>[] = [];
              let from = 0;
              item.chars.forEach((one, i) => {
                if (one.c !== mark && i < item.chars.length - 1) return;
                out.push(rangeOf(item, item.chars.slice(from, i + 1)));
                from = i + 1;
              });
              return out;
            }),
          getReviewedText: () => {
            need("1.4", "getReviewedText");
            return later(() => currentText(item));
          },
          insertText: (text: string, where: string) => rangeOf(item, put(item, [...item.chars], text, where)),
          insertParagraph: (text: string, where: string) => {
            const fresh = newParagraph(text, item);
            place(item, fresh, where);
            return paragraphOf(fresh);
          },
          insertTable: (_r: number, _c: number, where: string, values: string[][]) => {
            const fresh = t(values);
            place(item, fresh, where);
            return tableOf(fresh);
          },
          select: () => choose({ chars: item.chars, items: [item] }),
          delete: () => remove(item),
        },
        {
          styleBuiltIn: (value: string) => {
            item.style = value;
            if (!value.startsWith("List")) delete item.list;
          },
          style: (value: string) => (item.style = value),
          alignment: (value: string) => (item.align = value),
        },
      );
    }

    /** A paragraph of a cell: only what the reading of the body sees of it. */
    function cellOf(item: FakeTable, row: number, col: number): Record<string, unknown> {
      const inner = p(item.values[row][col]);
      return Object.assign(
        proxy(
          {
            ...Object.fromEntries(["style", "styleBuiltIn"].map((name) => [name, () => "Normal"])),
            text: () => item.values[row][col],
            alignment: () => "Left",
            isListItem: () => false,
            tableNestingLevel: () => 1,
            uniqueLocalId: () => {
              need("1.6", "uniqueLocalId");
              return `${item.id}-${row}-${col}`;
            },
          },
          {
            font: fontOf(() => inner.chars),
            listItemOrNullObject: Object.assign(proxy({ level: () => 0, listString: () => "" }, {}), { isNullObject: true }),
            select: () => choose({ chars: [], items: [item] }),
          },
        ),
        { parentTableOrNullObject: tableOf(item) },
      );
    }

    function tableOf(item: FakeTable): Record<string, unknown> {
      return proxy(
        { values: () => item.values.map((row) => [...row]), nestingLevel: () => 1, headerRowCount: () => 1 },
        {
          isNullObject: false,
          getCell: (row: number, col: number) => ({
            set value(text: string) {
              item.values[row][col] = text;
            },
          }),
          addRows: (_where: string, _count: number, values: string[][]) => item.values.push(...values.map((row) => [...row])),
          deleteRows: (start: number, n: number) => item.values.splice(start, n),
          insertParagraphAfter: (text: string) => {
            const fresh = newParagraph(text);
            place(item, fresh, "After");
            return paragraphOf(fresh);
          },
          select: () => choose({ chars: [], items: [item] }),
          delete: () => remove(item),
        },
        { styleBuiltIn: () => undefined, headerRowCount: () => undefined },
      );
    }

    const facade = (item: FakeItem): Record<string, unknown>[] =>
      item.kind === "p" ? [paragraphOf(item)] : item.values.flatMap((row, r) => row.map((_, c) => cellOf(item, r, c)));
    const add = (item: FakeItem, where: string) => (where === "Start" ? doc.items.unshift(item) : doc.items.push(item));

    const document = proxy(
      { changeTrackingMode: () => (need("1.4", "changeTrackingMode"), doc.tracking) },
      {
        body: {
          paragraphs: collection(() => doc.items.flatMap(facade)),
          tables: collection(() => doc.items.filter((item) => item.kind === "t").map(tableOf)),
          insertParagraph: (text: string, where: string) => {
            const fresh = newParagraph(text);
            add(fresh, where);
            return paragraphOf(fresh);
          },
          insertTable: (_r: number, _c: number, where: string, values: string[][]) => {
            const fresh = t(values);
            add(fresh, where);
            return tableOf(fresh);
          },
        },
        getSelection: () => {
          const { chars, items: chosen } = doc.selection ?? { chars: [], items: doc.items.slice(0, 1) };
          return proxy({ text: () => wordsOf(chars.filter((one) => one.mark !== "del")) }, { paragraphs: collection(() => chosen.flatMap(facade)) });
        },
        properties: {
          set title(value: string) {
            doc.title = value;
          },
        },
        onParagraphAdded: { add: (act: () => Promise<void>) => paragraphHandlers.push(act) },
        onParagraphChanged: { add: () => undefined },
        onParagraphDeleted: { add: () => undefined },
      },
      { changeTrackingMode: (value: "Off" | "TrackAll") => (doc.tracking = value) },
    );
    const context = {
      document,
      sync: async () => {
        await Promise.resolve();
        const ready = waiting;
        waiting = [];
        ready.forEach((show) => show());
      },
    };
    return act(context as never).finally(() => {
      if (JSON.stringify(doc.items) === before) return;
      undo.push(before);
      moved();
    });
  }

  function choose(selection: NonNullable<typeof doc.selection>): void {
    doc.selection = selection;
    listeners.forEach((act) => act());
    selectionHandlers.forEach((act) => act());
  }

  const office: OfficeApi = {
    onReady: async () => ({ host, platform: "Mac" }),
    EventType: { DocumentSelectionChanged: "documentSelectionChanged" },
    context: {
      displayLanguage: language,
      ...(dark === undefined ? {} : { officeTheme: { isDarkTheme: dark } }),
      requirements: { isSetSupported: (_name, version) => supported(version) },
      document: {
        url,
        addHandlerAsync: (_type, handler) => void selectionHandlers.push(handler),
        settings: { get: (name) => settings[name], set: (name, value) => void (settings[name] = value), saveAsync: (done) => done?.() },
      },
    },
  };

  return {
    office,
    word: { run } as unknown as WordApi,
    doc,
    settings,
    choose,
    /** What a person reads now, one string a paragraph, a table as its rows. */
    texts: () => doc.items.filter((item) => !item.gone).map((item) => (item.kind === "p" ? currentText(item) : item.values.map((row) => row.join(" | ")).join("\n"))),
    /** The person writes in the document. */
    type(id: string, text: string): void {
      const item = doc.items.find((one) => one.id === id);
      if (item?.kind !== "p" || currentText(item) === text) return;
      undo.push(JSON.stringify(doc.items));
      item.chars = [...text].map((c) => ({ c }));
      moved();
    },
    undo(): void {
      const last = undo.pop();
      if (!last) return;
      doc.items.splice(0, doc.items.length, ...(JSON.parse(last) as FakeItem[]));
      moved();
    },
    fail(times = 1): void {
      failNext = times;
    },
    subscribe(act: () => void): () => void {
      listeners.add(act);
      return () => void listeners.delete(act);
    },
  };
}

export type FakeWord = ReturnType<typeof createFakeWord>;
