import { useMemo } from "react";
import { cellText, type DocOp, type LocaleCode, type Sheet } from "@cocoon/shared";
import type { T } from "@cocoon/kit";
import type { SheetWord } from "../../../i18n/sheet-editor.js";
import { IconButton } from "@cocoon/kit";
import { cellAt, rangeName, rangeOf, sums, type Sel } from "./range.js";
import { SheetTabs } from "./SheetTabs.js";

interface SheetFootProps {
  sheets: Sheet[];
  sheet: Sheet;
  sel: Sel;
  locale: LocaleCode;
  t: T<SheetWord>;
  readOnly: boolean;
  chartsOpen: boolean;
  onCharts: () => void;
  onPick: (id: string) => void;
  onEdit: (ops: DocOp[]) => void;
}

/** The sheets, what the selected cells add up to, and the charts, shown or not. */
export function SheetFoot({ sheets, sheet, sel, locale, t, readOnly, chartsOpen, onCharts, onPick, onEdit }: SheetFootProps) {
  const range = rangeOf(sel);
  const name = rangeName(range);
  const total = useMemo(() => sums(sheet, range), [sheet, name]); // eslint-disable-line react-hooks/exhaustive-deps -- `name` stands for `range`
  const own = cellAt(sheet, sel.anchor.row, sel.anchor.col)?.format;
  const figure = (value: number) => cellText({ value, format: own === "currency" || own === "percent" ? own : "number" }, locale);
  return (
    <div className="csh-foot">
      <SheetTabs sheets={sheets} value={sheet.id} readOnly={readOnly} t={t} onPick={onPick} onEdit={onEdit} />
      {total.count > 1 && (
        <dl className="csh-sums">
          {total.numbers > 0
            ? <><dt>{t("total")}</dt><dd>{figure(total.sum)}</dd><dt>{t("average")}</dt><dd>{figure(total.average)}</dd></>
            : <><dt>{t("count")}</dt><dd>{total.count}</dd></>}
        </dl>
      )}
      {sheet.charts.length > 0 && <IconButton icon="chart-bar" label={t(chartsOpen ? "hideCharts" : "showCharts")} pressed={chartsOpen} onPress={onCharts} />}
    </div>
  );
}
