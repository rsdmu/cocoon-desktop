import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Slide } from "@cocoon/shared";
import { useT } from "../../../i18n/index.js";
import { slidesWords } from "../../../i18n/slides.js";
import { Chart } from "../sheet/Chart.js";
import { Editable, placeCaret } from "./Editable.js";
import { drawn } from "./model.js";
import "./SlideView.css";

export type Fit = "fits" | "small" | "over";

interface SlideViewProps {
  slide: Slide;
  /** Without it the slide is only shown. */
  onChange?: (slide: Slide) => void;
  /** What stands now, when this one is a proposal: the parts that differ are marked. */
  against?: Slide;
  onFit?: (fit: Fit) => void;
  /** The cell that has the focus, for « remove this row ». */
  onCell?: (row: number, col: number) => void;
  className?: string;
  /** Shown to a room: what is still too full gets smaller until all of it is read, since nobody can be told there. */
  whole?: boolean;
}

/** A slide with a table: closer lines first, then the sizes of the saved file, points and cells; no smaller than what is read from a chair. */
const TABLE_TEXT = ["close", "18-14", "18-12", "16-12"];

/** The chart is drawn at this width, then scaled, so that its words follow the size of the slide. */
const CHART_WIDTH = 640;
/** Beside points or a table it has less of the slide: drawn narrower, its words keep their size. */
const BESIDE_WIDTH = 420;
/** Beside points, as narrow as the names under its marks allow: none is left out for the sake of larger words. */
const besideWidth = ({ labels }: NonNullable<Slide["chart"]>) =>
  Math.min(CHART_WIDTH, Math.max(BESIDE_WIDTH, labels.length * (Math.max(0, ...labels.map((label) => label.length)) * 6.6 + 12)));
const HALF_WIDTH = 320;
const CHART_HEIGHT = 245;
const BESIDE_HEIGHT = 300;
const LEAST_HEIGHT = 110;

/** One slide, 16:9, in units of its own width: the same drawing in the strip, the editor and the full screen. */
export function SlideView({ slide, onChange, against, onFit, onCell, className, whole }: SlideViewProps) {
  const t = useT(slidesWords);
  const body = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [{ fit, text }, setFit] = useState<{ fit: Fit; text?: string }>({ fit: "fits" });
  const { table, chart } = drawn(slide);
  const tabled = table !== undefined;
  const told = useRef(onFit);
  told.current = onFit;

  // Too much text goes smaller by steps, a table by more of them; if that is not enough, the editor says so.
  useLayoutEffect(() => {
    const box = body.current;
    const page = root.current;
    if (!box || !page) return;
    const measure = () => {
      const over = () => box.scrollHeight > box.clientHeight + 1 || page.scrollHeight > page.clientHeight + 1;
      delete page.dataset.text;
      page.style.removeProperty("--squeeze");
      page.dataset.fit = "fits";
      let next: Fit = "fits";
      let text: string | undefined;
      if (over()) {
        page.dataset.fit = next = "small";
        for (const size of tabled ? TABLE_TEXT : []) {
          if (!over()) break;
          page.dataset.text = text = size;
        }
        if (over()) page.dataset.fit = next = "over";
        for (let part = 95; whole && part >= 30 && over(); part -= 5) page.style.setProperty("--squeeze", String(part / 100));
      }
      setFit({ fit: next, text });
      told.current?.(next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(page);
    return () => watch.disconnect();
  }, [slide, tabled, whole]);

  const edit = onChange ? (part: Partial<Slide>) => onChange({ ...slide, ...part, author: "user" }) : undefined;
  const changed = (now: unknown, was: unknown) => (against && JSON.stringify(now) !== JSON.stringify(was) ? "cv-changed" : "");
  // At once: a letter typed right after Enter belongs to the new line. What was changed is drawn first.
  const focusPart = (part: string, at = 0) => {
    flushSync(() => undefined);
    const el = root.current?.querySelector<HTMLElement>(`[data-part="${part}"]`);
    if (el) placeCaret(el, at);
  };

  const cover = slide.layout === "title";
  // Beside a table or a chart, points stand only when there are some; the one being written stays when it is emptied.
  const drawing = slide.layout === "table" || slide.layout === "chart";
  const had = useRef(false);
  const more = drawing && Boolean(slide.bulletsRight?.some((text) => text.trim()));
  const some = more || slide.bullets.some((text) => text.trim());
  had.current ||= some;
  const beside = drawing && (some || (had.current && onChange !== undefined && slide.bullets.length > 0));
  return (
    <div ref={root} className={`cv-slide ${className ?? ""}`} data-layout={slide.layout} data-beside={beside || undefined} data-both={(table && chart && true) || undefined} data-more={more || undefined} data-fit={fit} data-text={text}>
      <Editable
        className={`cv-slide-title ${changed(slide.title, against?.title)}`}
        value={slide.title}
        label={t("title")}
        placeholder={t("titleHere")}
        part="title"
        onChange={edit && ((title) => edit({ title }))}
        onKey={(e) => {
          if (e.key !== "Enter" || !edit) return;
          e.preventDefault();
          if (cover && slide.bullets.length === 0) edit({ bullets: [""] });
          focusPart("left-0");
        }}
      />
      <div ref={body} className="cv-slide-body">
        {(!drawing || beside) && (
          <Points
            side="left" plain={cover} items={slide.bullets} was={against?.bullets}
            onChange={edit && ((bullets) => edit({ bullets }))} focusPart={focusPart}
          />
        )}
        {(slide.layout === "two_columns" || more) && (
          <Points
            side="right" items={slide.bulletsRight ?? [""]} was={against ? against.bulletsRight ?? [] : undefined}
            onChange={edit && ((bulletsRight) => edit({ bulletsRight }))} focusPart={focusPart}
          />
        )}
        {table && (
          <SlideTable table={table} was={against?.table} marked={Boolean(against)} onChange={edit && ((table) => edit({ table }))} onCell={onCell} focusPart={focusPart} />
        )}
        {chart && (
          <SlideChart chart={chart} wide={!table && !beside} width={table ? HALF_WIDTH : beside ? besideWidth(chart) : CHART_WIDTH} className={changed(chart, against?.chart)} />
        )}
      </div>
    </div>
  );
}

interface PointsProps {
  side: "left" | "right";
  items: string[];
  was?: string[];
  plain?: boolean;
  onChange?: (items: string[]) => void;
  focusPart: (part: string, at?: number) => void;
}

function Points({ side, items, was, plain, onChange, focusPart }: PointsProps) {
  const t = useT(slidesWords);
  const replace = (at: number, remove: number, ...next: string[]) => {
    const copy = [...items];
    copy.splice(at, remove, ...next);
    onChange?.(copy);
  };
  return (
    <ul className="cv-points" data-plain={plain || undefined}>
      {items.map((text, i) => (
        // The place is the identity: a point has no id of its own.
        <li key={i} className={was && !was.includes(text) ? "cv-changed" : undefined}>
          <Editable
            value={text}
            label={t(plain ? "subtitle" : "point", { n: i + 1 })}
            placeholder={t(plain ? "subtitleHere" : "pointHere")}
            part={`${side}-${i}`}
            onChange={onChange && ((value) => replace(i, 1, value))}
            onLines={(lines, caret) => {
              const first = text.slice(0, caret.at) + lines[0];
              const last = lines[lines.length - 1];
              replace(i, 1, first, ...lines.slice(1, -1), last + text.slice(caret.end));
              focusPart(`${side}-${i + lines.length - 1}`, last.length);
            }}
            onKey={(e, caret) => {
              if (e.key === "Enter") {
                e.preventDefault();
                replace(i, 1, text.slice(0, caret.at), text.slice(caret.end));
                focusPart(`${side}-${i + 1}`);
              } else if (e.key === "Backspace" && caret.at === 0 && caret.end === 0 && i > 0) {
                e.preventDefault();
                replace(i - 1, 2, items[i - 1] + text);
                focusPart(`${side}-${i - 1}`, items[i - 1].length);
              } else if (e.key === "Delete" && caret.at === text.length && i < items.length - 1) {
                e.preventDefault();
                replace(i, 2, text + items[i + 1]);
                focusPart(`${side}-${i}`, text.length);
              } else if (e.key === "ArrowUp" && !e.altKey && caret.at === 0 && !e.shiftKey) {
                e.preventDefault();
                if (i > 0) focusPart(`${side}-${i - 1}`, items[i - 1].length);
                else focusPart("title", Infinity);
              } else if (e.key === "ArrowDown" && !e.altKey && caret.at === text.length && i < items.length - 1 && !e.shiftKey) {
                e.preventDefault();
                focusPart(`${side}-${i + 1}`);
              }
            }}
          />
        </li>
      ))}
    </ul>
  );
}

type TableData = NonNullable<Slide["table"]>;

interface SlideTableProps {
  table: TableData; was?: TableData; marked: boolean;
  onChange?: (table: TableData) => void; onCell?: (row: number, col: number) => void;
  focusPart: (part: string, at?: number) => void;
}

function SlideTable({ table, was, marked, onChange, onCell, focusPart }: SlideTableProps) {
  const t = useT(slidesWords);
  const cell = (row: number, col: number, text: string) => (
    <Editable
      value={text}
      label={row < 0 ? t("header", { col: col + 1 }) : t("cell", { row: row + 1, col: col + 1 })}
      part={`cell-${row}-${col}`}
      onFocus={() => onCell?.(row, col)}
      onChange={onChange && ((value) => {
        const next: TableData = { headers: [...table.headers], rows: table.rows.map((r) => [...r]) };
        if (row < 0) next.headers[col] = value;
        else next.rows[row][col] = value;
        onChange(next);
      })}
      onKey={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        if (row + 1 < table.rows.length) focusPart(`cell-${row + 1}-${col}`, Infinity);
      }}
    />
  );
  const mark = (now: string, before: string | undefined) => (marked && now !== before ? "cv-changed" : undefined);
  return (
    <table className="cv-slide-table">
      <thead>
        <tr>{table.headers.map((h, c) => <th key={c} scope="col" className={mark(h, was?.headers[c])}>{cell(-1, c, h)}</th>)}</tr>
      </thead>
      <tbody>
        {table.rows.map((r, i) => (
          <tr key={i}>{table.headers.map((_, c) => <td key={c} className={mark(r[c] ?? "", was?.rows[i]?.[c])}>{cell(i, c, r[c] ?? "")}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

function SlideChart({ chart, width, wide, className }: { chart: NonNullable<Slide["chart"]>; width: number; wide: boolean; className: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [{ scale, height }, setRoom] = useState({ scale: 1, height: CHART_HEIGHT });
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(([{ contentRect: room }]) => {
      const scale = room.width / width || 1;
      // Points above leave it less: drawn lower, so that the names under the bars are never cut.
      setRoom({ scale, height: Math.max(LEAST_HEIGHT, Math.min(wide ? CHART_HEIGHT : BESIDE_HEIGHT, Math.floor(room.height / scale) || CHART_HEIGHT)) });
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [width, wide]);
  const { type, labels, series } = chart;
  return (
    <div ref={box} className={`cv-slide-chart ${className}`}>
      <div style={{ width, height, transform: `scale(${scale})` }}>
        <Chart type={type} labels={labels} series={series} title="" height={series.length > 1 || type === "pie" ? height - 32 : height} />
      </div>
    </div>
  );
}
