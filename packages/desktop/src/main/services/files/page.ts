import type { Images } from "@cocoon/gateway";
import { pagesNow, type Block, type CanvasDoc, type Cell, type Sheet, type Slide, type TextRun } from "@cocoon/shared";
import { chartSvg, rangeOf } from "./chart.js";
import { escapeXml } from "./xml.js";

/** The printed page, on Letter paper as in Québec: complete HTML, without a script or anything fetched. */
export const esc = escapeXml;
type Locale = "en" | "fr";

const htmlRuns = (runs: TextRun[]): string =>
  runs.map((r) => {
    let text = esc(r.text).replace(/\n/g, "<br>").replace(/\t/g, "&emsp;");
    if (r.underline) text = `<u>${text}</u>`;
    if (r.italic) text = `<em>${text}</em>`;
    return r.bold ? `<strong>${text}</strong>` : text;
  }).join("");

const htmlTable = (headers: string[], rows: string[][]): string => {
  const row = (cells: string[], tag: string) => `<tr>${cells.map((c) => `<${tag}>${esc(c).replace(/\n/g, "<br>")}</${tag}>`).join("")}</tr>`;
  return `<table><thead>${row(headers, "th")}</thead><tbody>${rows.map((r) => row(r, "td")).join("")}</tbody></table>`;
};

function htmlList(items: Array<Extract<Block, { type: "list_item" }>>): string {
  let out = "";
  const open: Array<{ tag: string; indent: number }> = [];
  for (const item of items) {
    const tag = item.ordered ? "ol" : "ul";
    while (open.length && (open.at(-1)!.indent > item.indent || (open.at(-1)!.indent === item.indent && open.at(-1)!.tag !== tag))) {
      out += `</li></${open.pop()!.tag}>`;
    }
    if (open.length && open.at(-1)!.indent === item.indent) out += "</li>";
    else {
      out += `<${tag}>`;
      open.push({ tag, indent: item.indent });
    }
    out += `<li>${htmlRuns(item.runs)}`;
  }
  while (open.length) out += `</li></${open.pop()!.tag}>`;
  return out;
}

type Image = NonNullable<ReturnType<Images>>;
const inPage = (file: Image): string => `data:${file.mime};base64,${file.bytes.toString("base64")}`;

/** `sourceOf` says where the page finds a picture: in itself, unless it travels beside the page. */
export function htmlBlocks(blocks: Block[], images: Images, sourceOf: (file: Image, assetId: string) => string = inPage): string {
  let out = "";
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (b.type === "list_item") {
      const items = [b];
      for (let next = blocks[i + 1]; next?.type === "list_item"; next = blocks[i + 1]) {
        items.push(next);
        i += 1;
      }
      out += htmlList(items);
    } else if (b.type === "heading") out += `<h${b.level}>${htmlRuns(b.runs)}</h${b.level}>`;
    else if (b.type === "quote") out += `<blockquote>${htmlRuns(b.runs)}</blockquote>`;
    else if (b.type === "table") out += htmlTable(b.headers, b.rows);
    else if (b.type === "image") {
      const file = images(b.assetId);
      const words = b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : "";
      out += file
        ? `<figure><img alt="${esc(b.alt)}" src="${esc(sourceOf(file, b.assetId))}">${words}</figure>`
        : `<p><em>${esc(b.caption || b.alt)}</em></p>`;
    } else out += `<p${b.align && b.align !== "left" ? ` class="${b.align}"` : ""}>${htmlRuns(b.runs)}</p>`;
  }
  return out;
}

function cellWords(cell: Cell | undefined, locale: Locale): string {
  if (!cell) return "";
  if (cell.error) return cell.error;
  const { value } = cell;
  const tag = locale === "fr" ? "fr-CA" : "en-CA";
  if (typeof value === "boolean") return locale === "fr" ? (value ? "VRAI" : "FAUX") : value ? "TRUE" : "FALSE";
  if (typeof value !== "number") return value ?? "";
  if (cell.format === "currency") return new Intl.NumberFormat(tag, { style: "currency", currency: "CAD" }).format(value);
  if (cell.format === "percent") return new Intl.NumberFormat(tag, { style: "percent", maximumFractionDigits: 1 }).format(value);
  if (cell.format === "number") return new Intl.NumberFormat(tag, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  return new Intl.NumberFormat(tag, { useGrouping: false, maximumFractionDigits: 10 }).format(value);
}

function htmlSheet(sheet: Sheet, locale: Locale): string {
  const width = Math.max(1, ...sheet.rows.map((r) => r.length));
  const row = (cells: Cell[], index: number) =>
    `<tr>${Array.from({ length: width }, (_, c) => {
      const cell = cells[c];
      const tag = index === 0 ? "th" : "td";
      const kinds = [typeof cell?.value === "number" ? "num" : "", cell?.bold ? "bold" : ""].filter(Boolean).join(" ");
      return `<${tag}${kinds ? ` class="${kinds}"` : ""}>${esc(cellWords(cell, locale))}</${tag}>`;
    }).join("")}</tr>`;
  const [head, ...rest] = sheet.rows;
  const table = head ? `<table><thead>${row(head, 0)}</thead><tbody>${rest.map((r, i) => row(r, i + 1)).join("")}</tbody></table>` : "";
  const charts = sheet.charts.map((chart) => {
    const labels = rangeOf(sheet, chart.labelsRange).map((c) => cellWords(c, locale));
    const series = chart.valuesRanges.map((range) => {
      const cells = rangeOf(sheet, range);
      const named = typeof cells[0]?.value === "string";
      return { name: named ? String(cells[0]!.value) : "", values: (named ? cells.slice(1) : cells).map((c) => (typeof c?.value === "number" ? c.value : 0)) };
    });
    const extra = labels.length - Math.max(0, ...series.map((s) => s.values.length));
    return `<figure><figcaption>${esc(chart.title)}</figcaption>${chartSvg({ type: chart.type, labels: labels.slice(Math.max(0, extra)), series }, locale)}</figure>`;
  });
  return `<section class="sheet"><h2>${esc(sheet.name)}</h2>${table}${charts.join("")}</section>`;
}

function htmlSlide(slide: Slide, locale: Locale): string {
  const list = (lines: string[]) => (lines.length ? `<ul>${lines.map((l) => `<li>${esc(l).replace(/\n/g, "<br>")}</li>`).join("")}</ul>` : "");
  const body = slide.layout === "title"
    ? slide.bullets.map((l) => `<p class="center">${esc(l)}</p>`).join("")
    : slide.bulletsRight?.length
      ? `<div class="columns"><div>${list(slide.bullets)}</div><div>${list(slide.bulletsRight)}</div></div>`
      : list(slide.bullets);
  const table = slide.table ? htmlTable(slide.table.headers, slide.table.rows) : "";
  const chart = slide.chart ? chartSvg(slide.chart, locale) : "";
  const notes = slide.notes ? `<aside><strong>Notes</strong><br>${esc(slide.notes).replace(/\n/g, "<br>")}</aside>` : "";
  return `<section class="slide ${slide.layout}"><h1>${esc(slide.title).replace(/\n/g, "<br>")}</h1>${body}${table}${chart}${notes}</section>`;
}

function bodyOf(doc: CanvasDoc, locale: Locale, images: Images): { html: string; wide: boolean } {
  const { content } = doc;
  if (content.kind === "text") return { html: htmlBlocks(content.blocks, images), wide: false };
  if (content.kind === "sheet") return { html: content.sheets.map((s) => htmlSheet(s, locale)).join(""), wide: true };
  if (content.kind === "slides") return { html: content.slides.map((s) => htmlSlide(s, locale)).join(""), wide: true };
  if (content.kind === "source") {

    return { html: pagesNow(content).map((p) => `<section class="page"><h3>Page ${p.number}</h3><p>${esc(p.text).replace(/\n/g, "<br>")}</p></section>`).join(""), wide: false };
  }
  const { email } = content;
  const words = locale === "fr" ? { to: "À", cc: "Cc", subject: "Objet" } : { to: "To", cc: "Cc", subject: "Subject" };
  const line = (label: string, value: string) => (value ? `<tr><th>${label}</th><td>${esc(value)}</td></tr>` : "");
  const reply = email.replyTo ? `<blockquote><p>${esc(email.replyTo.from)} · ${esc(email.replyTo.date)}</p><p>${esc(email.replyTo.text).replace(/\n/g, "<br>")}</p></blockquote>` : "";
  return {
    html: `<table class="mail">${line(words.to, email.to.join(", "))}${line(words.cc, email.cc.join(", "))}${line(words.subject, email.subject)}</table>${htmlBlocks(email.blocks, images)}${reply}`,
    wide: false,
  };
}

const STYLE = (wide: boolean): string => `
@page{size:Letter${wide ? " landscape" : ""};margin:20mm 18mm;@bottom-center{content:counter(page) " / " counter(pages);font:9pt Arial,sans-serif;color:#555}}
*{box-sizing:border-box}
body{margin:0;color:#111;background:#fff;font:11pt/1.5 Geist,"Segoe UI",Helvetica,Arial,sans-serif;overflow-wrap:break-word}
h1,h2,h3{font-weight:600;line-height:1.25;margin:1.3em 0 .4em;break-after:avoid}h1{font-size:19pt}h2{font-size:14.5pt}h3{font-size:12pt}
body>:first-child,section>:first-child{margin-top:0}
p{margin:0 0 .7em;orphans:3;widows:3}.center{text-align:center}.right{text-align:right}
ul,ol{margin:0 0 .7em;padding-left:1.6em}li{margin:.15em 0}li ul,li ol{margin:0}
blockquote{margin:0 0 .9em;padding-left:1em;border-left:2px solid #bbb;color:#333}
table{border-collapse:collapse;width:100%;margin:.4em 0 1em;font-size:10pt}thead{display:table-header-group}tr{break-inside:avoid}
th,td{border:1px solid #bbb;padding:4px 7px;text-align:left;vertical-align:top}th{background:#f2f2f2;font-weight:600}
.num{text-align:right;font-variant-numeric:tabular-nums}.bold{font-weight:600}
.mail{width:auto}.mail th,.mail td{border:0;background:none;padding:1px 10px 1px 0}
figure{margin:1em 0;break-inside:avoid}figcaption{font-size:9.5pt;color:#444;margin:.3em 0}img,svg{max-width:100%;height:auto}img{max-height:200mm}
.sheet+.sheet,.slide+.slide,.page+.page{break-before:page}
.slide{font-size:15pt}.slide h1{font-size:26pt}.slide.title{padding-top:50mm;text-align:center}.columns{display:grid;grid-template-columns:1fr 1fr;gap:10mm}
aside{margin-top:8mm;padding-top:3mm;border-top:1px solid #bbb;font-size:10pt;color:#333;text-align:left}`;

export function printPage(doc: CanvasDoc, locale: Locale, images: Images): string {
  const { html, wide } = bodyOf(doc, locale, images);
  return (
    `<!DOCTYPE html><html lang="${locale}"><head><meta charset="utf-8"><title>${esc(doc.title)}</title>` +
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">` +
    `<style>${STYLE(wide)}</style></head><body>${html}</body></html>`
  );
}
