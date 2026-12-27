import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useLocale } from "../../../client/store.js";
import { useT } from "../../../i18n/index.js";
import { tagOf } from "@cocoon/kit";
import { chartWords } from "../../../i18n/sheet-editor.js";
import { chartLayout, type Series } from "./chartLayout.js";
import { slicePath, slices } from "./chartMath.js";
import { ChartPlot, colour, DASHES } from "./ChartPlot.js";
import "./Chart.css";

export interface ChartProps {
  type: "bar" | "line" | "pie";
  labels: string[];
  series: Series[];
  title: string;
  height?: number;
}

const MOST = 6;

function useWidth() {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(480);
  useEffect(() => {
    const node = box.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const read = () => node.clientWidth && setWidth(node.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  return { box, width };
}

/** Bars, lines or shares, drawn from numbers already calculated. Arrows go from one value to the next. */
export function Chart({ type, labels, series, title, height = 240 }: ChartProps) {
  const t = useT(chartWords);
  const locale = useLocale();
  const { box, width } = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const tag = tagOf(locale);
  const full = new Intl.NumberFormat(tag, { maximumFractionDigits: 2 });
  const short = new Intl.NumberFormat(tag, { notation: "compact", maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(tag, { style: "percent", maximumFractionDigits: 1 });

  const shown = series.slice(0, MOST);
  const parts = type === "pie" ? slices(labels, series[0]?.values ?? [], t("other")) : [];
  const count = type === "pie" ? parts.length : labels.length;
  const empty = count === 0 || shown.length === 0;

  /** What stands at one place: its name, then a line for each value. */
  const lines = (i: number): string[] =>
    type === "pie"
      ? [parts[i].label, full.format(parts[i].value), percent.format(parts[i].part)]
      : [labels[i], ...shown.map((s) => (shown.length > 1 ? `${s.name}\u2002${full.format(s.values[i] ?? 0)}` : full.format(s.values[i] ?? 0)))];
  const words = (i: number) => lines(i).join(", ");

  const onKey = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    let next: number | null | undefined;
    if (step) next = active === null ? (step > 0 ? 0 : count - 1) : (active + step + count) % count;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    else if (event.key === "Escape" && active !== null) next = null;
    if (next === undefined || empty) return;
    event.preventDefault();
    event.stopPropagation();
    setActive(next);
  };

  const at = active !== null && active < count ? active : null;
  const layout = type === "pie" || empty ? null : chartLayout(type, width, height, labels, shown, (v) => short.format(v), (v) => full.format(v));
  const legend = layout && shown.length > 1 && !layout.named;
  return (
    <figure className="csh-chart">
      {title && <figcaption className="csh-chart-title">{title}</figcaption>}
      {empty ? (
        <p className="csh-chart-none">{t("none")}</p>
      ) : (
        <div className="csh-chart-body" data-pie={type === "pie" || undefined}>
          {legend && (
            <ul className="csh-chart-legend" aria-hidden="true">
              {shown.map((s, i) => <li key={i}><Swatch i={i} line={type === "line"} /><span>{s.name}</span></li>)}
            </ul>
          )}
          <div
            ref={box} className="csh-chart-plot" style={{ height }} role="group" tabIndex={0}
            aria-label={t("plot", { title: title || t("chart") })}
            onKeyDown={onKey} onBlur={() => setActive(null)} onPointerLeave={() => setActive(null)}
          >
            <svg width={width} height={height} aria-hidden="true">
              {layout
                ? <ChartPlot kind={type as "bar" | "line"} at={layout} labels={labels} series={shown} active={at} onActive={setActive} write={(v) => short.format(v)} />
                : parts.map((p, i) => (
                    <path
                      key={i} className="csh-chart-slice" data-off={(at !== null && at !== i) || undefined}
                      d={slicePath(width / 2, height / 2, Math.min(width, height) / 2 - 2, p.from, p.to)} fill={colour(i)} onPointerMove={() => setActive(i)}
                    />
                  ))}
            </svg>
            {at !== null && <Tip x={layout ? layout.x(at) : width / 2} width={width} lines={lines(at)} />}
          </div>
          {type === "pie" && (
            <ul className="csh-chart-legend" aria-hidden="true">
              {parts.map((p, i) => <li key={i} data-off={(at !== null && at !== i) || undefined}><Swatch i={i} /><span>{p.label}</span><b>{percent.format(p.part)}</b></li>)}
            </ul>
          )}
        </div>
      )}
      {series.length > (type === "pie" ? 1 : MOST) && <p className="csh-chart-none">{t("more", { n: series.length - (type === "pie" ? 1 : MOST) })}</p>}
      <span className="csh-sr" aria-live="polite">{at !== null ? words(at) : ""}</span>
      <table className="csh-sr">
        <caption>{title}</caption>
        <thead><tr><td />{series.map((s, i) => <th key={i} scope="col">{s.name}</th>)}</tr></thead>
        <tbody>
          {labels.map((label, row) => (
            <tr key={row}><th scope="row">{label}</th>{series.map((s, i) => <td key={i}>{full.format(s.values[row] ?? 0)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Swatch({ i, line }: { i: number; line?: boolean }) {
  return line
    ? <svg width="16" height="8" aria-hidden="true"><path d="M0,4H16" stroke={colour(i)} strokeWidth="2" strokeDasharray={DASHES[i]} /></svg>
    : <i className="csh-chart-swatch" style={{ background: colour(i) }} />;
}

function Tip({ x, width, lines }: { x: number; width: number; lines: string[] }) {
  const [head, ...rest] = lines;
  return (
    <div className="csh-chart-tip" aria-hidden="true" style={{ left: Math.min(Math.max(x, 72), Math.max(72, width - 72)) }}>
      <b>{head}</b>{rest.map((line, i) => <span key={i}>{line}</span>)}
    </div>
  );
}
