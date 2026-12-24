import type { Cell, Sheet } from "@cocoon/shared";
import { escapeXml } from "./xml.js";

/** Charts for the printed page, as still SVG in greys that also print in black and white. */
export interface ChartData {
  type: "bar" | "line" | "pie";
  labels: string[];
  series: Array<{ name: string; values: number[] }>;
}

const TONES = ["#2b2b2b", "#8a8a8a", "#c4c4c4", "#5c5c5c", "#a8a8a8", "#dedede"];
const tone = (i: number): string => TONES[i % TONES.length];

const column = (letters: string): number => [...letters.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** The cells of « B1:B5 », row by row. */
export function rangeOf(sheet: Sheet, range: string): Array<Cell | undefined> {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i.exec(range.trim());
  if (!m) return [];
  const [c1, r1] = [column(m[1]), Number(m[2]) - 1];
  const [c2, r2] = m[3] ? [column(m[3]), Math.min(Number(m[4]) - 1, sheet.rows.length - 1)] : [c1, r1];
  const cells: Array<Cell | undefined> = [];
  for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= Math.min(c2, c1 + 500); c += 1) cells.push(sheet.rows[r]?.[c]);
  return cells;
}

function niceStep(span: number): number {
  const rough = span / 5 || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 2.5, 5, 10].find((n) => n * power >= rough) ?? 10) * power;
}

const text = (x: number, y: number, words: string, anchor = "middle"): string =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}">${escapeXml(words)}</text>`;
const short = (words: string, max: number): string => (words.length > max ? `${words.slice(0, max - 1)}…` : words);

export function chartSvg(chart: ChartData, locale: "en" | "fr"): string {
  const count = Math.max(0, ...chart.series.map((s) => s.values.length));
  if (count === 0) return "";
  const number = new Intl.NumberFormat(locale === "fr" ? "fr-CA" : "en-CA", { maximumFractionDigits: 2 });
  const keys = chart.type === "pie" ? Array.from({ length: count }, (_, i) => chart.labels[i] ?? "") : chart.series.map((s) => s.name);
  const legend = keys.map((k, i) => {
    if (!k) return "";
    const [x, y] = [20 + (i % 4) * 165, 322 + Math.floor(i / 4) * 18];
    return `<rect x="${x}" y="${y - 9}" width="10" height="10" fill="${tone(i)}"/>${text(x + 15, y, short(k, 24), "start")}`;
  }).join("");
  const height = 332 + Math.floor((keys.length - 1) / 4) * 18;
  const body = chart.type === "pie" ? pie(chart, number) : axes(chart, count, number);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 ${height}" width="680" role="img" font-family="Arial,sans-serif" font-size="11" fill="#222">${body}${legend}</svg>`;
}

function axes(chart: ChartData, count: number, number: Intl.NumberFormat): string {
  const values = chart.series.flatMap((s) => s.values);
  const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  const step = niceStep(high - low);
  const [bottom, top] = [Math.floor(low / step) * step, Math.ceil(high / step) * step || step];
  const [left, right, up, down] = [70, 670, 12, 275];
  const y = (v: number) => down - ((v - bottom) / (top - bottom)) * (down - up);
  const slot = (right - left) / count;
  let out = "";
  for (let v = bottom; v <= top + step / 2; v += step) {
    out += `<line x1="${left}" x2="${right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#ddd"/>${text(left - 6, y(v) + 4, number.format(v), "end")}`;
  }
  const every = Math.ceil(count / 16);
  for (let i = 0; i < count; i += every) out += text(left + slot * (i + 0.5), down + 18, short(chart.labels[i] ?? "", Math.max(4, Math.floor((slot * every) / 6))));
  chart.series.forEach((s, k) => {
    if (chart.type === "line") {
      const points = s.values.map((v, i) => `${(left + slot * (i + 0.5)).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
      out += `<polyline points="${points}" fill="none" stroke="${tone(k)}" stroke-width="2"/>`;
      return;
    }
    const wide = (slot * 0.7) / chart.series.length;
    s.values.forEach((v, i) => {
      const [from, to] = [Math.min(y(0), y(v)), Math.max(y(0), y(v))];
      out += `<rect x="${(left + slot * (i + 0.15) + wide * k).toFixed(1)}" y="${from.toFixed(1)}" width="${(wide * 0.94).toFixed(1)}" height="${(to - from).toFixed(1)}" fill="${tone(k)}"/>`;
    });
  });
  return `${out}<line x1="${left}" x2="${right}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="#777"/>`;
}

function pie(chart: ChartData, number: Intl.NumberFormat): string {
  const values = chart.series[0].values.map((v) => Math.max(0, v));
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return "";
  const [cx, cy, r] = [340, 150, 120];
  let angle = -Math.PI / 2;
  return values.map((v, i) => {
    if (!v) return "";
    const share = v / total;
    const turn = share * 2 * Math.PI;
    const point = (a: number, d = r) => `${(cx + d * Math.cos(a)).toFixed(1)} ${(cy + d * Math.sin(a)).toFixed(1)}`;
    const middle = angle + turn / 2;
    const shape = share > 0.9999
      ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${tone(i)}"/>`
      : `<path d="M${cx} ${cy}L${point(angle)}A${r} ${r} 0 ${turn > Math.PI ? 1 : 0} 1 ${point(angle + turn)}Z" fill="${tone(i)}" stroke="#fff"/>`;
    angle += turn;
    return shape + text(cx + (r + 26) * Math.cos(middle), cy + (r + 14) * Math.sin(middle) + 4, `${number.format(Math.round(share * 1000) / 10)} %`);
  }).join("");
}
