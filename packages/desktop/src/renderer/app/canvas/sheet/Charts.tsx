import { useState } from "react";
import { newId, type LocaleCode, type Sheet, type SheetChart } from "@cocoon/shared";
import { Button, Dialog, Field, IconButton, Segment } from "@cocoon/kit";
import type { T } from "@cocoon/kit";
import type { SheetWord } from "../../../i18n/sheet-editor.js";
import { Chart } from "./Chart.js";
import { chartData } from "./chartData.js";
import { readRange } from "./range.js";
import "./Charts.css";

interface ChartsProps {
  sheet: Sheet;
  locale: LocaleCode;
  t: T<SheetWord>;
  readOnly: boolean;
  onEdit: (chart: SheetChart) => void;
}

/** The figures of the sheet, drawn from its calculated cells: in the margin of a wide paper, else at its foot. */
export function Charts({ sheet, locale, t, readOnly, onEdit }: ChartsProps) {
  return (
    <ul className="csh-charts" aria-label={t("charts")}>
      {sheet.charts.map((chart) => (
        <li key={chart.id}>
          <Chart type={chart.type} title={chart.title} height={132} {...chartData(sheet, chart, locale)} />
          {!readOnly && <IconButton className="csh-chart-edit" icon="edit" label={t("editChart", { title: chart.title })} onPress={() => onEdit(chart)} />}
        </li>
      ))}
    </ul>
  );
}

interface ChartDialogProps {
  sheet: Sheet;
  chart: Omit<SheetChart, "id"> & { id?: string };
  locale: LocaleCode;
  t: T<SheetWord>;
  onClose: () => void;
  onSave: (charts: SheetChart[]) => void;
}

const listOf = (text: string) => text.split(/[,;]/).map((part) => part.trim().toUpperCase()).filter(Boolean);

export function ChartDialog({ sheet, chart, locale, t, onClose, onSave }: ChartDialogProps) {
  const [type, setType] = useState<SheetChart["type"]>(chart.type);
  const [title, setTitle] = useState(chart.title);
  const [labels, setLabels] = useState(chart.labelsRange);
  const [values, setValues] = useState(chart.valuesRanges.join(", "));
  const ranges = listOf(values);
  const wrongLabels = labels.trim() !== "" && !readRange(labels) ? t("rangeBad") : undefined;
  const wrongValues = !ranges.length || ranges.some((r) => !readRange(r)) ? t("rangeBad") : undefined;
  const now = { type, title: title.trim(), labelsRange: labels.trim().toUpperCase(), valuesRanges: ranges };
  const wrong = wrongLabels ?? wrongValues;
  const save = () => {
    if (wrong) return;
    const made = { ...now, id: chart.id ?? newId("ch") };
    onSave(chart.id ? sheet.charts.map((c) => (c.id === chart.id ? made : c)) : [...sheet.charts, made]);
  };
  return (
    <Dialog
      open onClose={onClose} size="m" title={chart.id ? t("editChart", { title: chart.title }) : t("newChart")}
      acts={
        <>
          {chart.id && <Button kind="danger" icon="delete" style={{ marginInlineEnd: "auto" }} onPress={() => onSave(sheet.charts.filter((c) => c.id !== chart.id))}>{t("deleteChart")}</Button>}
          <Button kind="plain" onPress={onClose}>{t("cancel")}</Button>
          <Button kind="solid" why={wrong} onPress={save}>{t(chart.id ? "save" : "insert")}</Button>
        </>
      }
    >
      <div className="csh-form">
        <Segment
          label={t("chartKind")} value={type} onChange={(id) => setType(id as SheetChart["type"])} full
          items={[{ id: "bar", label: t("bar"), icon: "chart-bar" }, { id: "line", label: t("line"), icon: "chart-line" }, { id: "pie", label: t("pie"), icon: "chart-pie" }]}
        />
        <Chart {...chartData(sheet, now, locale)} type={type} title={now.title} height={180} />
        <Field label={t("chartTitle")} value={title} onChange={setTitle} />
        <Field label={t("labels")} value={labels} onChange={setLabels} wrong={wrongLabels} />
        <Field label={t("values")} value={values} onChange={setValues} wrong={wrongValues} hint={t("valuesHint")} />
      </div>
    </Dialog>
  );
}
