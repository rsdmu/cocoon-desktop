import type { PointerEvent } from "react";
import type { ChartLayout, Series } from "./chartLayout.js";
import { barPath } from "./chartMath.js";

/** After the second, a line is also told by its dash. */
export const DASHES = [undefined, undefined, "6 3", "2 3", "8 3 2 3", "1 4"];
const COLOURS = ["var(--ct-chart-1)", "var(--ct-chart-2)", "var(--ct-chart-3)", "var(--ct-chart-4)", "var(--ct-chart-5)", "var(--ct-chart-6)"];
export const colour = (i: number) => COLOURS[i];

interface PlotProps {
  kind: "bar" | "line";
  at: ChartLayout;
  labels: string[];
  series: Series[];
  active: number | null;
  onActive: (i: number) => void;
  write: (value: number) => string;
}

export function ChartPlot({ kind, at, labels, series, active, onActive, write }: PlotProps) {
  const { width, height, top, foot, left, right, band, every, x, y } = at;
  const letters = Math.max(3, Math.floor((band * every) / 6.6));
  const inside = Math.min(band * 0.7, 28 * series.length);
  const bar = Math.max(1, inside / series.length - 2);
  const onMove = (event: PointerEvent<SVGRectElement>) => {
    const from = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - from.left) / (from.width || 1);
    onActive(Math.min(labels.length - 1, Math.max(0, Math.floor(share * labels.length))));
  };
  return (
    <>
      {at.ticks.map((v) => (v === 0 || !at.valued) && (
        <g key={v}>
          <path className={v === 0 ? "csh-chart-zero" : "csh-chart-grid"} d={`M${left},${y(v)}H${width - right}`} />
          {!at.valued && <text className="csh-chart-text" x={0} y={y(v)} dy="0.32em">{write(v)}</text>}
        </g>
      ))}
      {active !== null && <rect className="csh-chart-band" x={left + band * active} y={top} width={band} height={height - top - foot} />}
      {labels.map((label, i) => i % every === 0 && (
        <text key={i} className="csh-chart-text" x={x(i)} y={height - 6} textAnchor="middle">
          {label.length > letters ? `${label.slice(0, letters - 1)}…` : label}
        </text>
      ))}
      {series.map((s, k) => kind === "bar" ? (
        <g key={k} fill={colour(k)}>
          {labels.map((_, i) => <path key={i} d={barPath(x(i) - inside / 2 + k * (bar + 2) + 1, y(0), bar, y(s.values[i] ?? 0))} />)}
        </g>
      ) : (
        <g key={k}>
          <polyline className="csh-chart-line" stroke={colour(k)} strokeDasharray={DASHES[k]} points={labels.map((_, i) => `${x(i)},${y(s.values[i] ?? 0)}`).join(" ")} />
          {labels.map((_, i) => (i === active || i === labels.length - 1) && (
            <circle key={i} className="csh-chart-dot" cx={x(i)} cy={y(s.values[i] ?? 0)} r={4} fill={colour(k)} />
          ))}
          {at.named && <text className="csh-chart-text" x={width - right + 8} y={y(s.values[labels.length - 1] ?? 0)} dy="0.32em">{s.name}</text>}
        </g>
      ))}
      {at.valued && labels.map((_, i) => {
        const value = series[0].values[i] ?? 0;
        return <text key={i} className="csh-chart-text csh-chart-value" x={x(i)} y={y(value) + (value < 0 ? 14 : -5)} textAnchor="middle">{at.mark(value)}</text>;
      })}
      <rect x={left} y={0} width={Math.max(0, width - left - right)} height={height} fill="transparent" onPointerMove={onMove} onPointerDown={onMove} />
    </>
  );
}
