import { useEffect, useState } from "react";
import type { Slide } from "@cocoon/shared";
import { Button, IconButton, Segment } from "@cocoon/kit";
import { useT } from "../../../i18n/index.js";
import { useLocale } from "../../../client/store.js";
import { slidesWords } from "../../../i18n/slides.js";
import { readNumber } from "./model.js";
import "./ChartData.css";

type ChartValue = NonNullable<Slide["chart"]>;

/** The figures of a chart, as a small table under the slide. */
export function ChartData({ chart, onChange }: { chart: ChartValue; onChange: (chart: ChartValue) => void }) {
  const t = useT(slidesWords);
  const { labels, series } = chart;
  const values = (change: (list: number[], s: number) => number[]) => series.map((s, i) => ({ ...s, values: change(labels.map((_, r) => s.values[r] ?? 0), i) }));
  const name = (at: number, text: string) => onChange({ ...chart, series: series.map((s, i) => (i === at ? { ...s, name: text } : s)) });

  return (
    <section className="cv-chartdata" aria-label={t("chartData")}>
      <div className="cv-chartdata-head">
        <h3>{t("chartData")}</h3>
        <Segment
          label={t("chartType")} value={chart.type} onChange={(type) => onChange({ ...chart, type: type as ChartValue["type"] })}
          items={[{ id: "bar", label: t("bar"), icon: "chart-bar" }, { id: "line", label: t("line"), icon: "chart-line" }, { id: "pie", label: t("pie"), icon: "chart-pie" }]}
        />
      </div>
      <div className="cv-chartdata-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("labels")}</th>
              {series.map((s, i) => (
                <th key={i} scope="col">
                  <span className="cv-chartdata-cell">
                    <input aria-label={t("seriesOf", { n: i + 1 })} value={s.name} onChange={(e) => name(i, e.target.value)} />
                    {series.length > 1 && <IconButton icon="close" label={t("deleteSeries", { n: i + 1 })} onPress={() => onChange({ ...chart, series: series.filter((_, k) => k !== i) })} />}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {labels.map((label, r) => (
              <tr key={r}>
                <th scope="row">
                  <input aria-label={t("labelOf", { n: r + 1 })} value={label} onChange={(e) => onChange({ ...chart, labels: labels.map((l, i) => (i === r ? e.target.value : l)) })} />
                </th>
                {series.map((s, c) => (
                  <td key={c}>
                    <span className="cv-chartdata-cell">
                      <NumberCell
                        label={t("valueOf", { series: s.name || t("seriesOf", { n: c + 1 }), label: label || t("labelOf", { n: r + 1 }) })}
                        value={s.values[r] ?? 0}
                        onChange={(n) => onChange({ ...chart, series: values((list, i) => (i === c ? list.map((v, k) => (k === r ? n : v)) : list)) })}
                      />
                      {c === series.length - 1 && labels.length > 1 && (
                        <IconButton icon="close" label={t("deleteItem", { n: r + 1 })}
                          onPress={() => onChange({ ...chart, labels: labels.filter((_, i) => i !== r), series: values((list) => list.filter((_, i) => i !== r)) })} />
                      )}
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="cv-chartdata-foot">
        <Button icon="add" kind="plain" onPress={() => onChange({ ...chart, labels: [...labels, `${t("row")} ${labels.length + 1}`], series: values((list) => [...list, 0]) })}>{t("addItem")}</Button>
        {chart.type !== "pie" && series.length < 6 && (
          <Button icon="add" kind="plain" onPress={() => onChange({ ...chart, series: [...series, { name: `${t("column")} ${series.length + 1}`, values: labels.map(() => 0) }] })}>{t("addSeries")}</Button>
        )}
        {chart.type === "pie" && series.length > 1 && <p>{t("pieFirst")}</p>}
      </div>
    </section>
  );
}

/** Keeps what is typed (« 12, ») until it is a number; says so when it is not one. */
function NumberCell({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  const t = useT(slidesWords);
  const locale = useLocale();
  const show = (n: number) => (locale === "fr" ? String(n).replace(".", ",") : String(n));
  const [text, setText] = useState(show(value));
  useEffect(() => {
    setText((now) => (readNumber(now) === value ? now : show(value)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new figure or language rewrites what is typed
  }, [value, locale]);
  const wrong = readNumber(text) === null;
  return (
    <input
      inputMode="decimal" className="cv-chartdata-number" aria-label={label} aria-invalid={wrong || undefined} title={wrong ? t("notNumber") : undefined}
      value={text} onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setText(e.target.value);
        const n = readNumber(e.target.value);
        if (n !== null) onChange(n);
      }}
      onBlur={() => setText(show(value))}
    />
  );
}
