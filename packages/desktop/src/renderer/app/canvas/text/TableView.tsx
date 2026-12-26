import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { textWords } from "../../../i18n/text-editor.js";
import { useT } from "../../../i18n/index.js";
import { IconButton, Menu, type MenuItem, isComposing } from "@cocoon/kit";
import { choose, useChosen } from "../chosen.js";
import type { BlockActs } from "./BlockView.js";
import { cellsOf, type CellProposal, type Proposal } from "./proposals.js";
import { CellWords } from "./StaticBlock.js";
import { mapOffset } from "./sync.js";
import { addCol, addRow, cellAt, figures, pasteCells, removeCol, removeRow, setCell, widthOf, type Table } from "./table.js";

const PLACE = (row: number, col: number) => `${row}:${col}`;

/** Each cell is a small field of its own: plain words, and Tab goes from one to the next. */
export function TableView({ block, acts, proposals }: { block: Table; acts: BlockActs; proposals?: Proposal[] }) {
  const t = useT(textWords);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ row: 0, col: 0 });
  const table = useRef(block);
  table.current = block;
  const cols = widthOf(block);
  const chosen = useChosen();
  const comes = cellsOf(proposals, chosen);
  /** The cell being written in: an answer that comes there waits until the person leaves it. */
  const [writing, setWriting] = useState<string | null>(null);

  const go = (row: number, col: number) => {
    const cell = box.current?.querySelector<HTMLElement>(`[data-cell="${PLACE(row, col)}"]`);
    if (!cell) return;
    cell.focus();
    if (cell.isContentEditable) document.getSelection()?.selectAllChildren(cell);
  };
  const change = (next: Table, row = at.row, col = at.col) => {
    acts.core.setBlock(next, { step: true });
    go(Math.min(row, next.rows.length - 1), Math.min(col, widthOf(next) - 1));
  };
  const write = useRef((row: number, col: number, text: string) => acts.core.setBlock(setCell(table.current, row, col, text))).current;

  const place = (el: EventTarget | null): [number, number] | null => {
    const key = el instanceof Element ? el.closest<HTMLElement>("[data-cell]")?.dataset.cell : undefined;
    return key ? (key.split(":").map(Number) as [number, number]) : null;
  };
  const keys = (event: KeyboardEvent) => {
    const here = place(event.target);
    if (!here || isComposing(event.nativeEvent)) return;
    const [row, col] = here;
    const last = block.rows.length - 1;
    const run = (act: () => void) => { event.preventDefault(); act(); };
    if (event.key === "Escape") return run(() => acts.leave(block.id, 1));
    if (event.key === "Tab") {
      const next = (row + 1) * cols + col + (event.shiftKey ? -1 : 1);
      if (next < 0) return run(() => acts.leave(block.id, -1));
      if (next >= (last + 2) * cols) return run(() => change(addRow(block, last + 1), last + 1, 0));
      return run(() => go(Math.floor(next / cols) - 1, next % cols));
    }
    if (event.key === "Enter" && !event.shiftKey) return run(() => (row < last ? go(row + 1, col) : change(addRow(block, last + 1), last + 1, col)));
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const by = event.key === "ArrowDown" ? 1 : -1;
      if (event.shiftKey || !onEdge(event.target as HTMLElement, by)) return;
      run(() => (row + by < -1 || row + by > last ? acts.leave(block.id, by) : go(row + by, col)));
    }
  };

  /** A menu gives the focus back to its button first; then it goes in the cell. */
  const pick = (next: Table, row = at.row, col = at.col) => window.setTimeout(() => change(next, row, col), 0);
  const items: MenuItem[] = [
    { id: "above", label: t("rowAbove"), onPress: () => pick(addRow(block, Math.max(0, at.row)), Math.max(0, at.row)) },
    { id: "below", label: t("rowBelow"), onPress: () => pick(addRow(block, at.row + 1), at.row + 1) },
    { id: "before", label: t("colBefore"), onPress: () => pick(addCol(block, at.col)) },
    { id: "after", label: t("colAfter"), onPress: () => pick(addCol(block, at.col + 1), at.row, at.col + 1) },
    { id: "line", kind: "line" },
    ...(at.row >= 0 && block.rows.length > 1 ? [{ id: "row", label: t("rowDelete"), onPress: () => pick(removeRow(block, at.row)) }] : []),
    ...(cols > 1 ? [{ id: "col", label: t("colDelete"), onPress: () => pick(removeCol(block, at.col)) }] : []),
    { id: "table", label: t("tableDelete"), danger: true, onPress: () => acts.remove(block.id) },
  ];

  const inFigures = figures(block);
  const line = (row: number) => Array.from({ length: cols }, (_, col) => {
    const column = block.headers[col]?.trim() || t("column", { n: col + 1 });
    const Tag = row < 0 ? "th" : "td";
    const label = row < 0 ? t("header", { column: col + 1 }) : t("cell", { column, row: row + 1 });
    const answer = writing === PLACE(row, col) ? undefined : comes.get(PLACE(row, col));
    return (
      <Tag key={col} scope={row < 0 ? "col" : undefined} className={inFigures[col] ? "cv-figures" : undefined}>
        {answer
          ? <Proposed place={PLACE(row, col)} was={cellAt(block, row, col)} answer={answer} chosen={chosen === answer.id} label={`${label}. ${t("proposes")}`} />
          : <Cell row={row} col={col} text={cellAt(block, row, col)} write={write} label={label} />}
      </Tag>
    );
  });

  return (
    <div
      ref={box}
      className="cv-table-box"
      onKeyDown={keys}
      onFocus={(event) => {
        const here = place(event.target);
        if (here && (here[0] !== at.row || here[1] !== at.col)) setAt({ row: here[0], col: here[1] });
        setWriting(here && (event.target as HTMLElement).isContentEditable ? PLACE(...here) : null);
      }}
      onBlur={() => setWriting(null)}
      onPaste={(event) => {
        const here = place(event.target);
        const text = event.clipboardData.getData("text/plain");
        if (!here || !text.includes("\t")) return;
        event.preventDefault();
        change(pasteCells(block, here[0], here[1], text), here[0], here[1]);
      }}
    >
      <div className="cv-table-scroll">
        <table className="cv-table" aria-label={t("tableLabel", { cols, rows: block.rows.length })}>
          <thead><tr>{line(-1)}</tr></thead>
          <tbody>{block.rows.map((_, row) => <tr key={row}>{line(row)}</tr>)}</tbody>
        </table>
      </div>
      <div className="cv-table-acts cv-glass" data-own="">
        <Menu label={t("tableActs")} items={items} side="bottom-end"
          trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("tableActs")} expanded={expanded} onPress={onPress} />} />
      </div>
    </div>
  );
}

/** An answer that waits in its cell, decided at the foot of the page. The keys of the table go through it. */
function Proposed({ place, was, answer, chosen, label }: { place: string; was: string; answer: CellProposal; chosen: boolean; label: string }) {
  return (
    <div
      className="cv-cell cv-cell-proposed" role="group" tabIndex={-1} aria-label={label} aria-current={chosen || undefined}
      contentEditable={false} suppressContentEditableWarning data-own="" data-cell={place} data-change={answer.id}
      onFocus={() => {
        // The engine of Safari leaves the caret in the cell before: what is typed would go there, unseen.
        document.getSelection()?.removeAllRanges();
        choose(answer.id);
      }}
      onClick={() => choose(answer.id)}
    >
      <CellWords was={was} now={answer.text} />
    </div>
  );
}

function onEdge(cell: HTMLElement, by: 1 | -1): boolean {
  const found = document.getSelection();
  const line = found?.rangeCount ? found.getRangeAt(0).getClientRects?.()[0] : undefined;
  if (!line?.height) return true;
  const box = cell.getBoundingClientRect();
  return by > 0 ? box.bottom - line.bottom < line.height : line.top - box.top < line.height;
}

interface CellProps { row: number; col: number; text: string; label: string; write: (row: number, col: number, text: string) => void }

/** The browser writes in it; it is drawn again only when the words come from elsewhere. */
const Cell = memo(function Cell({ row, col, text, label, write }: CellProps) {
  const ref = useRef<HTMLDivElement>(null);
  const read = () => (ref.current?.innerText ?? ref.current?.textContent ?? "").replace(/\n$/, "");
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || (el.textContent ?? "") === text || read() === text) return;
    const found = document.getSelection();
    const at = document.activeElement === el && found?.anchorNode && el.contains(found.anchorNode) ? mapOffset(el.textContent ?? "", text, found.anchorOffset) : -1;
    el.textContent = text;
    if (at >= 0 && el.firstChild) found!.collapse(el.firstChild, Math.min(at, text.length));
  }, [text]);
  return (
    <div
      ref={ref}
      data-cell={PLACE(row, col)}
      className="cv-cell"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      onInput={(event) => { if (!(event.nativeEvent as InputEvent).isComposing) write(row, col, read()); }}
      onCompositionEnd={() => write(row, col, read())}
    />
  );
});
