import type { Block, Cell, DocContent, Sheet, Slide } from "@cocoon/shared";

/**
 * Versions of a document share most of their blocks in memory. On disk each shared part is
 * written once, in `pool`, and the versions name it by its place.
 */
export type Packed =
  | { kind: "text"; blocks: number[] }
  | { kind: "email"; email: Omit<Extract<DocContent, { kind: "email" }>["email"], "blocks">; blocks: number[] }
  | { kind: "slides"; slides: number[] }
  | { kind: "sheet"; sheets: Array<{ sheet: Omit<Sheet, "rows">; rows: number[] }> }
  | { kind: "source"; whole: number };

export function createPacker() {
  const pool: unknown[] = [];
  const places = new Map<unknown, number>();
  const place = (part: object): number => {
    let at = places.get(part);
    if (at === undefined) {
      at = pool.push(part) - 1;
      places.set(part, at);
    }
    return at;
  };
  const pack = (content: DocContent): Packed => {
    switch (content.kind) {
      case "text":
        return { kind: "text", blocks: content.blocks.map(place) };
      case "email": {
        const { blocks, ...email } = content.email;
        return { kind: "email", email, blocks: blocks.map(place) };
      }
      case "slides":
        return { kind: "slides", slides: content.slides.map(place) };
      case "sheet":
        return { kind: "sheet", sheets: content.sheets.map(({ rows, ...sheet }) => ({ sheet, rows: rows.map(place) })) };
      case "source":
        return { kind: "source", whole: place(content) };
    }
  };
  return { pool, pack };
}

export function unpack(packed: Packed, pool: unknown[]): DocContent {
  switch (packed.kind) {
    case "text":
      return { kind: "text", blocks: packed.blocks.map((i) => pool[i] as Block) };
    case "email":
      return { kind: "email", email: { ...packed.email, blocks: packed.blocks.map((i) => pool[i] as Block) } };
    case "slides":
      return { kind: "slides", slides: packed.slides.map((i) => pool[i] as Slide) };
    case "sheet":
      return { kind: "sheet", sheets: packed.sheets.map((s) => ({ ...s.sheet, rows: s.rows.map((i) => pool[i] as Cell[]) })) };
    case "source":
      return pool[packed.whole] as DocContent;
  }
}
