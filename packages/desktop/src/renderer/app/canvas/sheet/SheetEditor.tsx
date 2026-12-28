import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { MAX_COLS, MAX_ROWS, toA1, type DocOp, type Sheet, type SheetChart } from "@cocoon/shared";
import { actions, useLocale } from "../../../client/store.js";
import { useT } from "../../../i18n/index.js";
import { sheetWords } from "../../../i18n/sheet-editor.js";
import { Button, State, showKeys, toast, useCoarse, useNarrow } from "@cocoon/kit";
import { tell as tellPage, type EditorProps } from "../../areas.js";
import { placeOf } from "../../chat/Sources.js";
import { choose as chooseChange, useChosen } from "../chosen.js";
import { useZoom } from "../context.js";
import { ChartDialog, Charts } from "./Charts.js";
import { DraftInput } from "./DraftInput.js";
import { editText, entered } from "./edits.js";
import { FormulaBar } from "./FormulaBar.js";
import { Grid, type GridHandle } from "./Grid.js";
import { pendingOf, previewOf, proposedCells } from "./pending.js";
import { ProposalUnder } from "./Proposals.js";
import { LAST_CELL, at, cellAt, isOne, rangeName, rangeOf, usedSize, type Range, type Sel } from "./range.js";
import { SheetFoot } from "./SheetFoot.js";
import { newSheet } from "./SheetTabs.js";
import { SheetTools } from "./SheetTools.js";
import { useCellActs } from "./useCellActs.js";
import { useClipboard } from "./useClipboard.js";
import { useDraft } from "./useDraft.js";
import { useGridKeys } from "./useGridKeys.js";
import { selOf, usePlaces, useToldSelection } from "./usePlaces.js";
import "./SheetEditor.css";

/** Under this height the charts begin put away: the cells come first. */
const SHORT = 720;

const NO_SHEETS: Sheet[] = [];

/** The spreadsheet of the canvas. Every value comes calculated from the store; this only shows and asks. */
export function SheetEditor({ doc, sessionId, changeSets, readOnly }: EditorProps) {
  const t = useT(sheetWords);
  const sheets = doc.content.kind === "sheet" ? doc.content.sheets : NO_SHEETS;
  const [chosen, setChosen] = useState<string | null>(null);
  const sheet = sheets.find((s) => s.id === chosen) ?? sheets[0];
  // In a sheet each entry and each press is an act: undone one by one, however fast they come.
  const edit = useCallback((ops: DocOp[]) => void actions.edit(doc.id, ops, { step: true }).catch(() => undefined), [doc.id]);
  if (sheet) return <SheetWork doc={doc} sessionId={sessionId} sheets={sheets} sheet={sheet} changeSets={changeSets} readOnly={readOnly} edit={edit} onSheet={setChosen} />;
  const add = () => edit([{ op: "add_sheet", sheet: newSheet(sheets, t) }]);
  return (
    <div className="csh-sheet">
      <State kind="empty" title={t("noSheet")} acts={readOnly ? undefined : <Button onPress={add}>{t("addFirst")}</Button>} />
    </div>
  );
}

interface SheetWorkProps extends EditorProps {
  sheets: Sheet[];
  sheet: Sheet;
  edit: (ops: DocOp[]) => void;
  onSheet: (id: string) => void;
}

function SheetWork({ doc, sessionId, sheets, sheet, changeSets, readOnly, edit, onSheet }: SheetWorkProps) {
  const t = useT(sheetWords);
  const locale = useLocale();
  const narrow = useNarrow();
  const coarse = useCoarse();
  const { zoom } = useZoom();
  const root = useRef<HTMLDivElement>(null);
  const grid = useRef<GridHandle>(null);
  const focus = () => grid.current?.focus();
  const [widths, setWidths] = useState<Record<string, Record<number, number>>>({});
  const [said, setSaid] = useState("");
  const [chartsOpen, setChartsOpen] = useState(!narrow && window.innerHeight > SHORT);
  const [chart, setChart] = useState<(Omit<SheetChart, "id"> & { id?: string }) | null>(null);

  const { sel, select, goTo, flash, chosen } = usePlaces(doc.id, sheets, sheet, onSheet);
  const { row, col } = sel.anchor;
  const range = rangeOf(sel);
  const active = cellAt(sheet, row, col);
  const rest = editText(active, locale);
  const used = useMemo(() => usedSize(sheet), [sheet]);
  const rows = Math.min(MAX_ROWS, Math.max(used.rows + 50, 100, row + 20));
  const cols = Math.min(MAX_COLS, Math.max(used.cols + 5, 26, col + 3));
  useToldSelection(doc.id, sheet, range, chosen, locale);

  const draft = useDraft({
    locale, rest, onLeave: focus,
    onCommit: (text) => acts.write([{ row, col, cell: entered(sheet, sel.anchor, text, locale) }]),
    onMove: (dRow, dCol) => select(at(Math.min(MAX_ROWS - 1, Math.max(0, row + dRow)), Math.min(MAX_COLS - 1, Math.max(0, col + dCol)))),
  });
  const editing = draft.draft !== null;
  const begin = (mode: "type" | "edit", text: string) => { if (!readOnly) draft.begin(mode, text, narrow ? "field" : "cell"); };
  const clipboard = useClipboard({
    sheet, sheets, range, locale, readOnly, onEdit: edit,
    here: () => document.activeElement?.getAttribute("role") === "grid" && !!root.current?.contains(document.activeElement),
    onPasted: (r) => { select(selOf(r)); setSaid(t("pasted", { range: rangeName(r) })); },
    onPast: () => toast({ text: t("cellPast", { cell: LAST_CELL }), tone: "warning" }),
    onCopied: (r) => setSaid(t("copied", { range: rangeName(r) })),
    onBlocked: () => toast({ text: t("pasteBlocked", { keys: showKeys("Mod+V") }), tone: "warning" }),
  });
  const acts = useCellActs({ sheet, sel, locale, readOnly, t, clipboard, edit, select, commit: draft.commit, focus, onDraft: (text) => begin("edit", text), onChart: setChart });
  const tell = (r: Range) => setSaid(isOne(r) ? "" : t("selected", { range: rangeName(r) }));
  const choose = (next: Sel) => {
    draft.commit();
    select(next);
    tell(rangeOf(next));
  };
  const onKeyDown = useGridKeys({
    sheet, sel, rows, cols, readOnly, page: () => grid.current?.page() ?? 20,
    onSelect: choose, onEdit: () => begin("edit", rest), onType: () => begin("type", ""), onAct: acts.act, onBold: acts.bold,
  });

  const chosenChange = useChosen();
  const proposals = useMemo(() => pendingOf(changeSets, chosenChange), [changeSets, chosenChange]);
  const proposed = useMemo(
    () => proposedCells(proposals, sheet.id, previewOf(sheets, proposals).find((s) => s.id === sheet.id)),
    [proposals, sheets, sheet.id],
  );
  const here = proposed.get(row)?.get(col)?.proposal;
  // The words at the foot decide on what is seen: to come to a proposed cell is to choose its change.
  const hereId = here?.change.id;
  const from = active?.from;
  useEffect(() => {
    if (hereId && !readOnly) chooseChange(hereId);
  }, [hereId, readOnly]);

  const input = {
    ...draft.field, draft: draft.draft, rest, readOnly, label: t("content", { name: toA1(row, col) }),
    list: draft.help && { id: draft.help.id, index: draft.help.index },
  };

  return (
    <div ref={root} className="csh-sheet">
      <div className="csh-paper" style={{ "--csh-zoom": zoom } as CSSProperties}>
        <FormulaBar
          name={toA1(row, col)} colour={active?.fill && t(`fill_${active.fill}`)} t={t} editing={editing} help={draft.help} onFunction={draft.take} onCancel={draft.cancel}
          onAccept={() => draft.accept(narrow ? 1 : 0, 0)} onGo={(r) => { draft.commit(); goTo(sheet.id, r); tell(r); focus(); }}
          source={from && { place: [from.fileName, placeOf(from.location, locale)].filter(Boolean).join(", "), onOpen: () => tellPage("citation", { sessionId, citation: from }) }}
          tools={!readOnly && (
            <SheetTools t={t} range={range} active={active} narrow={narrow} locale={locale} onBold={acts.bold} onFormat={acts.format} onSum={acts.sum} onChart={acts.chart} onAct={acts.act} />
          )}
        >
          <DraftInput {...input} ref={draft.inField} className="csh-field" placeholder={t(readOnly ? "readOnly" : "contentHint")} onStart={() => draft.begin("edit", rest, "field")} />
        </FormulaBar>
        <div className="csh-body">
          <Grid
            key={sheet.id} ref={grid} sheet={sheet} rows={rows} cols={cols} widths={widths[sheet.id] ?? {}} sel={sel} locale={locale} t={t}
            coarse={coarse} zoom={zoom} readOnly={readOnly} proposed={proposed} refs={draft.refs} flash={flash} editing={editing}
            editor={editing && !narrow && <DraftInput {...input} ref={draft.inCell} className="csh-editor" />}
            under={here?.change.reason && !editing && <ProposalUnder t={t} proposal={here} />}
            onPoint={draft.point} onSelect={choose} onEdit={() => begin("edit", rest)} onKeyDown={onKeyDown} onFill={acts.fillTo}
            onWidth={(c, width) => setWidths((old) => ({ ...old, [sheet.id]: { ...old[sheet.id], [c]: width } }))}
          />
          {chartsOpen && sheet.charts.length > 0 && <Charts sheet={sheet} locale={locale} t={t} readOnly={readOnly} onEdit={setChart} />}
        </div>
        {used.rows === 0 && !editing && proposed.size === 0 && <p className="csh-blank">{t("emptySheet")}</p>}
      </div>
      <SheetFoot
        sheets={sheets} sheet={sheet} sel={sel} locale={locale} t={t} readOnly={readOnly} chartsOpen={chartsOpen}
        onCharts={() => setChartsOpen((open) => !open)} onPick={(id) => { draft.commit(); onSheet(id); }} onEdit={edit}
      />
      <span className="csh-sr" role="status">{said}</span>
      {chart && (
        <ChartDialog
          sheet={sheet} chart={chart} locale={locale} t={t} onClose={() => setChart(null)}
          onSave={(charts) => { edit([{ op: "set_charts", sheetId: sheet.id, charts }]); setChart(null); setChartsOpen(true); }}
        />
      )}
    </div>
  );
}
