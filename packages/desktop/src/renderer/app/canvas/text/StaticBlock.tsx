import { Fragment, type ReactNode } from "react";
import type { Block, TextRun } from "@cocoon/shared";
import type { Piece } from "./proposals.js";
import { cellAt, figures, widthOf } from "./table.js";
import { Picture } from "./ImageView.js";

/** Words that are read and not written: a proposal, or a document that is only shown. */
function Words({ pieces }: { pieces: Array<TextRun & { kind?: Piece["kind"] }> }) {
  return pieces.map((piece, i) => {
    let node: ReactNode = piece.text;
    if (piece.bold) node = <strong>{node}</strong>;
    if (piece.italic) node = <em>{node}</em>;
    if (piece.underline) node = <u>{node}</u>;
    if (piece.kind === "del") return <del key={i} className="cv-del">{node}</del>;
    if (piece.kind === "ins") return <ins key={i} className="cv-ins">{node}</ins>;
    return <Fragment key={i}>{node}</Fragment>;
  });
}

interface Props {
  docId: string;
  block: Block;
  /** The number of an item in its list. */
  n?: number;
  pieces?: Piece[];
  /** What the table would replace: the cells that change show both. */
  before?: Block;
}

export function StaticBlock({ docId, block, n, pieces, before }: Props) {
  if (block.type === "image") return <Picture docId={docId} block={block} />;
  if (block.type === "table") {
    const was = before?.type === "table" ? before : null;
    const cell = (row: number, col: number) => {
      const now = cellAt(block, row, col);
      const old = was ? cellAt(was, row, col) : now;
      return old === now ? now : <>{old ? <del className="cv-del">{old}</del> : null}{old && now ? " " : null}{now ? <ins className="cv-ins">{now}</ins> : null}</>;
    };
    const cols = Array.from({ length: widthOf(block) }, (_, i) => i);
    const inFigures = figures(block);
    const look = (col: number) => (inFigures[col] ? "cv-figures" : undefined);
    return (
      <div className="cv-table-scroll">
        <table className="cv-table">
          <thead><tr>{cols.map((c) => <th key={c} scope="col" className={look(c)}>{cell(-1, c)}</th>)}</tr></thead>
          <tbody>{block.rows.map((_, r) => <tr key={r}>{cols.map((c) => <td key={c} className={look(c)}>{cell(r, c)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    );
  }
  const words = <Words pieces={pieces ?? block.runs} />;
  return <TextTag block={block} n={n}>{words}</TextTag>;
}

type TagProps = { block: Exclude<Block, { type: "table" | "image" }>; n?: number; children?: ReactNode; textRef?: (el: HTMLElement | null) => void; holder?: string };

/** The real element of each style, so that a screen reader moves by headings, lists and quotes. */
export function TextTag({ block, n, children, textRef, holder }: TagProps) {
  const own = { ref: textRef, "data-text": textRef ? "" : undefined, "data-holder": holder, className: "cv-prose" };
  switch (block.type) {
    case "heading": {
      const Tag = `h${block.level}` as "h1" | "h2" | "h3";
      return <Tag {...own}>{children}</Tag>;
    }
    case "quote": return <blockquote className="cv-quote"><p {...own}>{children}</p></blockquote>;
    case "list_item": {
      const item = <li {...own} aria-level={block.indent + 1}>{children}</li>;
      const style = { marginInlineStart: `calc(${block.indent} * var(--ct-space-6))` };
      const look = `cv-list cv-list-${block.indent % 3}`;
      return block.ordered ? <ol className={look} start={n} style={style}>{item}</ol> : <ul className={look} style={style}>{item}</ul>;
    }
    default: return <p {...own} style={block.align && block.align !== "left" ? { textAlign: block.align } : undefined}>{children}</p>;
  }
}
