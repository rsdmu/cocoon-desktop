import type { IconName } from "./props.js";

/**
 * The drawings of the icons: one grid of 20, drawn inside 16 of it, one stroke, round ends, no
 * fill. Straight lines stand on whole or half units. One act, one drawing, one name: the name
 * says the act, never the shape. `dots` are the only filled parts.
 */
type Drawing = { line?: string; dots?: readonly (readonly [number, number])[] };

/** A circle, as a path. */
const ring = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;

/** A box with round corners of 1.5, as a path. */
const box = (x: number, y: number, w: number, h: number) =>
  `M${x + 1.5} ${y}h${w - 3}a1.5 1.5 0 0 1 1.5 1.5v${h - 3}a1.5 1.5 0 0 1-1.5 1.5h${3 - w}a1.5 1.5 0 0 1-1.5-1.5v${3 - h}a1.5 1.5 0 0 1 1.5-1.5z`;

const LIDS = "M2 10s3-5.5 8-5.5 8 5.5 8 5.5-3 5.5-8 5.5S2 10 2 10z";
/** A page with its corner folded: every kind of file is drawn on it. */
const PAGE =
  "M11.5 2.5H6A1.5 1.5 0 0 0 4.5 4v12A1.5 1.5 0 0 0 6 17.5h8a1.5 1.5 0 0 0 1.5-1.5V6.5zM11.5 2.5v4h4";

const DRAWINGS: Record<IconName, Drawing> = {
  // The kit of Triage
  close: { line: "M5 5l10 10M15 5 5 15" },
  halt: { line: box(5, 5, 10, 10) },
  back: { line: "M12 5l-5 5 5 5" },
  "chevron-down": { line: "M5 8l5 5 5-5" },
  "chevron-up": { line: "M5 12l5-5 5 5" },
  "chevron-right": { line: "M8 5l5 5-5 5" },
  search: { line: `${ring(9, 9, 5.5)}M13 13l4 4` },
  minus: { line: "M4 10h12" },
  add: { line: "M10 4v12M4 10h12" },
  more: { dots: [[4.5, 10], [10, 10], [15.5, 10]] },
  undo: { line: "M7 4 3 8l4 4M3 8h9.5a4.5 4.5 0 0 1 0 9H8" },
  redo: { line: "M13 4l4 4-4 4M17 8H7.5a4.5 4.5 0 0 0 0 9H12" },
  download: { line: "M10 3v10M6 9l4 4 4-4M4 16.5h12" },
  upload: { line: "M10 13V3M6 7l4-4 4 4M4 16.5h12" },
  share: { line: `${ring(8, 6.5, 3)}M2.5 16.5a5.5 5.5 0 0 1 11 0M15.5 7v5M13 9.5h5` },
  delete: {
    line: "M3.5 5.5h13M8 5.5v-2h4v2M5 5.5l.7 9.6a1.5 1.5 0 0 0 1.5 1.4h5.6a1.5 1.5 0 0 0 1.5-1.4l.7-9.6",
  },
  copy: {
    line: "M9 7.5h6A1.5 1.5 0 0 1 16.5 9v6a1.5 1.5 0 0 1-1.5 1.5H9A1.5 1.5 0 0 1 7.5 15V9A1.5 1.5 0 0 1 9 7.5zM4.5 12.5a1 1 0 0 1-1-1V5A1.5 1.5 0 0 1 5 3.5h6.5a1 1 0 0 1 1 1",
  },
  edit: { line: "M13.5 3.5a2.12 2.12 0 0 1 3 3L7 16l-4 1 1-4z" },
  pin: { line: "M7 3h6M7.5 3v5L5 11.5h10L12.5 8V3M10 11.5v6" },
  eye: { line: `${LIDS}${ring(10, 10, 2.25)}` },
  "eye-off": {
    line: "M8.2 4.7A8 8 0 0 1 10 4.5c5 0 8 5.5 8 5.5a14 14 0 0 1-2 2.7M11.9 15.2a7.4 7.4 0 0 1-1.9.3C5 15.5 2 10 2 10a13 13 0 0 1 2.1-2.8M3.5 3.5l13 13",
  },
  check: { line: "M4 10.5l4 4 8-9" },
  retry: { line: "M16.5 10a6.5 6.5 0 1 1-2-4.7l2 1.95M16.5 3.5v3.75h-3.75" },
  send: { line: "M10 16.5V4M5 9l5-5 5 5" },
  mic: { line: "M7.5 5a2.5 2.5 0 0 1 5 0v4.5a2.5 2.5 0 0 1-5 0zM4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" },
  settings: { line: `M3 6.5h6.5M14 6.5h3M3 13.5h3M10.5 13.5H17${ring(11.75, 6.5, 2.25)}${ring(8.25, 13.5, 2.25)}` },
  help: { line: `${ring(10, 10, 7)}M8 8a2 2 0 1 1 3 1.75c-.7.4-1 .75-1 1.5M10 13.75h.01` },
  menu: { line: "M3 5.5h14M3 10h14M3 14.5h14" },
  info: { line: `${ring(10, 10, 7)}M10 9.5v4M10 6.5h.01` },
  warning: {
    line: "M8.7 3.75 2.6 14.25a1.5 1.5 0 0 0 1.3 2.25h12.2a1.5 1.5 0 0 0 1.3-2.25L11.3 3.75a1.5 1.5 0 0 0-2.6 0zM10 7.5v4M10 14h.01",
  },
  history: { line: "M3.5 10a6.5 6.5 0 1 0 2-4.7L3.5 7.25M3.5 3.5v3.75h3.75M10 6.5V10l2.5 1.5" },
  bell: { line: "M5 8a5 5 0 0 1 10 0c0 4 2 5.5 2 5.5H3S5 12 5 8M8.5 16.5a1.75 1.75 0 0 0 3 0" },
  external: {
    line: "M12 3.5h4.5V8M16.5 3.5l-7 7M8.5 4.5H5A1.5 1.5 0 0 0 3.5 6v9A1.5 1.5 0 0 0 5 16.5h9a1.5 1.5 0 0 0 1.5-1.5v-3.5",
  },
  expand: { line: "M12 3.5h4.5V8M16.5 3.5l-5 5M8 16.5H3.5V12M3.5 16.5l5-5" },

  // Files
  file: { line: PAGE },
  folder: {
    line: "M3 5.5A1.5 1.5 0 0 1 4.5 4H8l1.75 2h5.75A1.5 1.5 0 0 1 17 7.5V14a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14z",
  },
  "text-doc": { line: `${PAGE}M7.5 10.5h5M7.5 13.5h3` },
  sheet: { line: `${PAGE}M7 10h6v4.5H7zM10 10v4.5M7 12.25h6` },
  slides: { line: `${box(2.5, 3.5, 15, 9.5)}M10 13v3.5M6.5 16.5h7` },
  word: { line: `${PAGE}M7 10.5l1.5 4 1.5-3.5 1.5 3.5 1.5-4` },
  email: { line: `${box(2.5, 4.5, 15, 11)}M3 5.5l7 5.5 7-5.5` },
  scan: {
    line: "M3.5 7V5A1.5 1.5 0 0 1 5 3.5h2M13 3.5h2A1.5 1.5 0 0 1 16.5 5v2M16.5 13v2a1.5 1.5 0 0 1-1.5 1.5h-2M7 16.5H5A1.5 1.5 0 0 1 3.5 15v-2M3 10h14",
  },
  save: {
    line: "M5 3.5h8.5l3 3V15a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 15V5A1.5 1.5 0 0 1 5 3.5zM7 3.5v4h5.5v-4M6.5 16.5v-5h7v5",
  },
  print: {
    line: "M6 7.5v-4h8v4M6 14.5H4.5A1.5 1.5 0 0 1 3 13V9a1.5 1.5 0 0 1 1.5-1.5h11A1.5 1.5 0 0 1 17 9v4a1.5 1.5 0 0 1-1.5 1.5H14M6 12h8v5H6z",
  },
  attach: {
    line: "M15.5 9.5l-6 6a3.5 3.5 0 0 1-5-5L11 4a2.35 2.35 0 0 1 3.3 3.3L8 13.6a1.15 1.15 0 0 1-1.65-1.65L12 6.5",
  },

  // Places
  chat: {
    line: "M4.5 3.5h11A1.5 1.5 0 0 1 17 5v7.5a1.5 1.5 0 0 1-1.5 1.5H8.5l-4 3.5V14A1.5 1.5 0 0 1 3 12.5V5a1.5 1.5 0 0 1 1.5-1.5z",
  },
  canvas: { line: "M6 2.5v15M14 2.5v15M2.5 6h15M2.5 14h15" },
  split: { line: `${box(3, 4.5, 14, 11)}M10 4.5v11` },
  collapse: { line: "M16.5 8H12V3.5M12 8l4.5-4.5M3.5 12H8v4.5M8 12l-4.5 4.5" },
  plug: { line: "M7.5 2.5v4M12.5 2.5v4M5 6.5h10V9a5 5 0 0 1-10 0zM10 14v3.5" },
  puzzle: {
    line: "M4.5 6.5H8V5a1.75 1.75 0 0 1 3.5 0v1.5H15V10h1a1.75 1.75 0 0 1 0 3.5h-1V17H4.5v-3.5h1a1.75 1.75 0 0 0 0-3.5h-1z",
  },
  phone: { line: `${box(5.5, 2.5, 9, 15)}M9 15h2` },
  computer: { line: `${box(3.5, 4, 13, 9)}M2 16h16` },
  globe: { line: `${ring(10, 10, 7)}M3 10h14M10 3c2 2 3 4.3 3 7s-1 5-3 7c-2-2-3-4.3-3-7s1-5 3-7z` },
  link: {
    line: "M8.5 11.5a3 3 0 0 0 4.25 0l3-3a3 3 0 0 0-4.25-4.25l-1 1M11.5 8.5a3 3 0 0 0-4.25 0l-3 3a3 3 0 0 0 4.25 4.25l1-1",
  },
  sun: {
    line: `${ring(10, 10, 3.25)}M10 2.5V4M10 16v1.5M2.5 10H4M16 10h1.5M4.7 4.7l1.05 1.05M14.25 14.25l1.05 1.05M15.3 4.7l-1.05 1.05M5.75 14.25 4.7 15.3`,
  },
  moon: { line: "M16.5 11.5a7 7 0 1 1-8-8 5.7 5.7 0 0 0 8 8z" },
  key: { line: `${ring(6.5, 13.5, 3)}M8.65 11.35 16 4M13 7l2.5 2.5` },
  shield: { line: "M10 2.5l6 2.25V9.5c0 3.75-2.5 6.5-6 8-3.5-1.5-6-4.25-6-8V4.75z" },
  cpu: {
    line: `${box(5, 5, 10, 10)}M8.5 8.5h3v3h-3zM8 2.5V5M12 2.5V5M8 15v2.5M12 15v2.5M2.5 8H5M2.5 12H5M15 8h2.5M15 12h2.5`,
  },
  play: { line: "M6.5 4l9 6-9 6z" },

  // Writing
  bold: { line: "M6 3.5h5a3.25 3.25 0 0 1 0 6.5H6zM6 10h6a3.25 3.25 0 0 1 0 6.5H6z" },
  italic: { line: "M8.5 3.5h6M5.5 16.5h6M11.5 3.5l-3 13" },
  underline: { line: "M5.5 3.5V9a4.5 4.5 0 0 0 9 0V3.5M4.5 16.5h11" },
  heading: { line: "M2.5 15l4-10 4 10M3.9 11.5h5.2M17.3 9.2V15M17.3 12.1a2.7 2.7 0 1 1-5.4 0 2.7 2.7 0 0 1 5.4 0" },
  list: { line: "M8 5.5h9M8 10h9M8 14.5h9", dots: [[4, 5.5], [4, 10], [4, 14.5]] },
  "list-ordered": {
    line: "M9 5.5h8M9 10h8M9 14.5h8M3.5 4 5 3.25V8M3.5 12.75a1.1 1.1 0 1 1 2 .6l-2 2.65h2.25",
  },
  quote: { line: "M8.5 5.5H4v5h4.5zM8.5 10.5c0 2-1 3.25-3 4M16 5.5h-4.5v5H16zM16 10.5c0 2-1 3.25-3 4" },
  table: { line: `${box(3, 4, 14, 12)}M3 8h14M3 12h14M10 8v8` },
  image: { line: `${box(3, 4, 14, 12)}${ring(7.25, 8, 1.25)}M3 14l4-3 3 2.25L13.5 10l3.5 3.25` },
  "align-left": { line: "M3 5h14M3 10h8M3 15h11" },
  "align-center": { line: "M3 5h14M6 10h8M4.5 15h11" },
  "align-right": { line: "M3 5h14M9 10h8M6 15h11" },
  sum: { line: "M15 6V4H5l5.5 6L5 16h10v-2" },
  "chart-bar": { line: "M3.5 16.5h13M5.5 13.5v-4M10 13.5V4M14.5 13.5V7" },
  "chart-line": { line: "M3.5 3.5v13h13M6.5 12.5l3-3.5 2.5 2 4-5" },
  "chart-pie": { line: "M8.5 5a6 6 0 1 0 6 6h-6zM11.5 2.5A5.5 5.5 0 0 1 17 8h-5.5z" },
  at: { line: `${ring(10, 10, 3)}M13 7v4a2 2 0 0 0 4 0v-1a7 7 0 1 0-3 5.75` },
  slash: { line: "M12.5 3.5l-5 13" },

  // A change that is proposed
  accept: { line: `${ring(10, 10, 7)}M7 10.25l2.25 2.25 4-4.75` },
  reject: { line: `${ring(10, 10, 7)}M7.75 7.75l4.5 4.5M12.25 7.75l-4.5 4.5` },
};

export const ICON_NAMES = Object.keys(DRAWINGS) as IconName[];

/** The dots of a drawing: a shade heavier than the stroke, or they fade at 16. */
const DOT = 1.25;

export function drawing(name: IconName): { line: string; dots: string } {
  const { line = "", dots = [] } = DRAWINGS[name];
  return { line, dots: dots.map(([x, y]) => ring(x, y, DOT)).join("") };
}
