/** Round steps for an axis: 1, 2 or 5 times a power of ten, zero always included. */
export function niceTicks(min: number, max: number, wanted = 4): number[] {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  const span = high - low || 1;
  const raw = span / wanted;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= raw - power * 1e-9) ?? 10 * power;
  const first = Math.floor(low / step + 1e-9);
  const last = Math.max(first + 1, Math.ceil(high / step - 1e-9));
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

export interface Slice { label: string; value: number; part: number; from: number; to: number }

/** At most six slices; the rest is one slice named `other`. A share below zero has no slice. */
export function slices(labels: string[], values: number[], other: string): Slice[] {
  let items = labels.map((label, i) => ({ label, value: values[i] ?? 0 })).filter((x) => x.value > 0);
  if (items.length > 6) {
    const rest = items.slice(5).reduce((sum, x) => sum + x.value, 0);
    items = [...items.slice(0, 5), { label: other, value: rest }];
  }
  const total = items.reduce((sum, x) => sum + x.value, 0);
  let at = 0;
  return items.map((x) => {
    const part = x.value / total;
    const slice = { ...x, part, from: at, to: at + part };
    at += part;
    return slice;
  });
}

/** One slice of a circle, from the top, clockwise. */
export function slicePath(cx: number, cy: number, r: number, from: number, to: number): string {
  if (to - from > 0.9999) return `M${cx},${cy - r}a${r},${r} 0 1 1 0,${2 * r}a${r},${r} 0 1 1 0,${-2 * r}Z`;
  const point = (t: number) => `${(cx + r * Math.sin(2 * Math.PI * t)).toFixed(2)},${(cy - r * Math.cos(2 * Math.PI * t)).toFixed(2)}`;
  return `M${cx},${cy}L${point(from)}A${r},${r} 0 ${to - from > 0.5 ? 1 : 0} 1 ${point(to)}Z`;
}

/** A bar whose far end alone is rounded. */
export function barPath(x: number, zero: number, w: number, end: number): string {
  const r = Math.min(3, w / 2, Math.abs(end - zero));
  const s = end < zero ? 1 : -1;
  return `M${x},${zero}V${end + s * r}Q${x},${end} ${x + r},${end}H${x + w - r}Q${x + w},${end} ${x + w},${end + s * r}V${zero}Z`;
}
