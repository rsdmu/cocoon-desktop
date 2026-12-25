import { cleanText, decodeEntities } from "./characters.js";

interface Table {
  rows: string[][];
  row: string[] | null;
  cell: string[] | null;
}

/** Puts words on lines. Marks (« ## », « - ») wait for the first word, so that nothing empty is written. */
export class MarkdownWriter {
  private parts: string[] = [];
  private bytes = 0;
  private breaks = 0;
  private space = false;
  private mark = "";
  private lists: Array<{ ordered: boolean; next: number }> = [];
  private table: Table | null = null;
  private headings = 0;
  private pre = 0;

  constructor(private readonly maxBytes: number) {}

  get full(): boolean {
    return this.bytes > this.maxBytes;
  }

  private put(text: string): void {
    this.bytes += Buffer.byteLength(text);
    (this.table?.cell ?? this.parts).push(text);
  }

  text(raw: string): void {
    // Between the cells of a table there is only white space, or a mistake.
    if (this.table && !this.table.cell) return;
    const decoded = cleanText(decodeEntities(raw));
    if (this.pre > 0 && !this.table) {
      if (!decoded) return;
      this.start();
      this.put(decoded);
      return;
    }
    // A space that stands alone is left as it is: to replace each by itself takes seconds on a page made of them.
    const words = decoded.replace(/[\t\n\f][ \t\n\f]*| [ \t\n\f]+/g, " ");
    const trimmed = words.trim();
    if (!trimmed) {
      if (words) this.space = true;
      return;
    }
    const spaced = this.space || words.startsWith(" ");
    const started = this.start();
    if (spaced && !started) this.put(" ");
    const body = words.replace(/^ | $/g, "");
    this.put(this.table ? body.replaceAll("|", "\\|") : body);
    this.space = words.endsWith(" ");
  }

  /** Writes the waiting line breaks and marks. True when a line has just begun. */
  private start(): boolean {
    this.space = false;
    if (this.table) return this.table.cell?.length === 0;
    const first = this.parts.length === 0;
    if (!first && this.breaks === 0 && !this.mark) return false;
    if (!first) this.put("\n".repeat(Math.max(1, this.breaks)));
    this.put(this.mark || this.indent(this.lists.length));
    this.breaks = 0;
    this.mark = "";
    return true;
  }

  private indent(depth: number): string {
    return this.lists.slice(0, Math.min(depth, 8)).map((list) => (list.ordered ? "   " : "  ")).join("");
  }

  break(lines: 1 | 2): void {
    if (this.table || this.headings > 0) this.space = true;
    // Right after « - » a paragraph starts on the same line.
    else if (!this.mark) this.breaks = Math.max(this.breaks, this.lists.length > 0 ? 1 : lines);
  }

  openHeading(level: number): void {
    if (this.table) this.useAsLayout();
    if (this.headings === 0) {
      this.break(2);
      this.mark += `${"#".repeat(level)} `;
    }
    this.headings += 1;
  }

  closeHeading(): void {
    this.headings -= 1;
    if (this.headings === 0) this.endBlock(2);
  }

  /** A block that said nothing leaves no mark behind. */
  private endBlock(lines: 1 | 2): void {
    this.mark = "";
    this.break(lines);
  }

  openList(ordered: boolean, start: number): void {
    this.break(this.lists.length > 0 ? 1 : 2);
    this.lists.push({ ordered, next: start });
  }

  closeList(): void {
    this.lists.pop();
    this.break(this.lists.length > 0 ? 1 : 2);
  }

  openItem(): void {
    if (this.table) {
      this.space = true;
      return;
    }
    const list = this.lists.at(-1);
    this.mark = "";
    this.break(1);
    this.mark = `${this.indent(this.lists.length - 1)}${list?.ordered ? `${list.next}.` : "-"} `;
    if (list) list.next += 1;
  }

  closeItem(): void {
    this.endBlock(1);
  }

  openPre(): void {
    if (!this.table && this.pre === 0) {
      this.break(2);
      this.start();
      this.put("```\n");
    }
    this.pre += 1;
  }

  closePre(): void {
    this.pre -= 1;
    if (!this.table && this.pre === 0) {
      this.put("\n```");
      this.break(2);
    }
  }

  openTable(): void {
    if (this.table) this.useAsLayout();
    this.break(2);
    this.table = { rows: [], row: null, cell: null };
  }

  openRow(): void {
    if (!this.table) return this.break(1);
    this.closeRow();
    this.table.row = [];
  }

  openCell(span: number): void {
    if (!this.table) return this.break(1);
    this.closeCell();
    this.table.row ??= [];
    for (let extra = 1; extra < span; extra += 1) this.table.row.push("");
    this.table.cell = [];
    this.space = false;
  }

  closeCell(): void {
    if (!this.table) return this.break(1);
    if (!this.table.cell) return;
    this.table.row?.push(this.table.cell.join(""));
    this.table.cell = null;
    this.space = false;
  }

  closeRow(): void {
    if (!this.table) return this.break(1);
    this.closeCell();
    if (this.table.row?.some((cell) => cell !== "")) this.table.rows.push(this.table.row);
    this.table.row = null;
  }

  closeTable(): void {
    if (!this.table) {
      this.break(2);
      return;
    }
    this.closeRow();
    const { rows } = this.table;
    this.table = null;
    this.break(2);
    if (rows.length === 0) return;
    const isGrid = rows.length > 1 && rows.some((row) => row.length > 1);
    const lines = isGrid
      ? rows.map((row) => `| ${row.join(" | ")} |`)
      : rows.map((row) => row.filter(Boolean).join(" · "));
    if (isGrid) lines.splice(1, 0, `|${" --- |".repeat(rows[0].length)}`);
    this.start();
    this.put(lines.join(`\n${this.indent(this.lists.length)}`));
    this.break(2);
  }

  /** A title or a table inside a cell: this table places parts of the page, it holds no data. */
  private useAsLayout(): void {
    const table = this.table;
    if (!table) return;
    this.table = null;
    const pieces = [...table.rows.flat(), ...(table.row ?? []), table.cell?.join("") ?? ""];
    for (const piece of pieces) {
      if (!piece) continue;
      this.break(1);
      this.start();
      this.put(piece.replaceAll("\\|", "|"));
    }
    this.break(2);
  }

  result(): string {
    return this.parts.join("").replace(/^\n+/, "").trimEnd();
  }
}
