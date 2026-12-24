import { capText, MAX_TEXT_BYTES, plainLine } from "./characters.js";
import { isHidden, isLetter, readTag, type Tag } from "./htmlTag.js";
import { MarkdownWriter } from "./markdownWriter.js";

/**
 * HTML → words a person could read, as light Markdown. One pass from left to right: a page is
 * hostile input, so nothing here goes back over what it has read more than a bounded number of steps.
 */

/** How far up the open elements we look for the one a tag closes. */
const MAX_WALK = 512;
/** No real page of this size has more. The rest is left out, so that a hostile one ends soon. */
const MAX_TAGS = 200_000;

const set = (names: string): Set<string> => new Set(names.split(" "));

const VOID = set("area base br col embed hr img input link meta param source track wbr");
/** Their content is not markup: everything up to the end tag is one piece. */
const RAW = set("script style noscript iframe noembed noframes xmp textarea title");
const DROPPED = set(
  "template svg math object canvas audio video nav footer select datalist button dialog menu applet map",
);
const BLOCKS = set(
  "address article aside blockquote body center details div dl dt dd fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table ul",
);
const TABLE_PARTS = set("table thead tbody tfoot tr td th caption");
const SPACED = set("p h1 h2 h3 h4 h5 h6 pre table blockquote dl hr");

/** A start tag that closes an earlier one left open: what it closes, and where the search stops. */
const IMPLIED: Record<string, { closes: Set<string>; within: Set<string> }> = {
  li: { closes: set("li"), within: set("ul ol table td th") },
  dt: { closes: set("dt dd"), within: set("dl table td th") },
  dd: { closes: set("dt dd"), within: set("dl table td th") },
  td: { closes: set("td th"), within: set("tr table") },
  th: { closes: set("td th"), within: set("tr table") },
  tr: { closes: set("tr caption"), within: set("table") },
  thead: { closes: set("thead tbody tfoot caption"), within: set("table") },
  tbody: { closes: set("thead tbody tfoot caption"), within: set("table") },
  tfoot: { closes: set("thead tbody tfoot caption"), within: set("table") },
};
const PARAGRAPH = { closes: set("p"), within: set("table td th caption li button") };

interface Page {
  title: string;
  text: string;
}

function convert(html: string, dropForms: boolean, maxBytes: number): Page & { droppedForm: boolean } {
  // ASCII only: `toLowerCase` on the whole page could change its length.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const out = new MarkdownWriter(maxBytes);
  const open: Array<{ name: string; drops: boolean }> = [];
  const counts = new Map<string, number>();
  let dropping = 0;
  let title = "";
  let tags = 0;
  let droppedForm = false;

  const opened = (tag: Tag): void => {
    const { name } = tag;
    if (/^h[1-6]$/.test(name)) out.openHeading(Number(name[1]));
    else if (name === "ul" || name === "ol") {
      const start = Number.parseInt(tag.attributes.get("start") ?? "1", 10);
      out.openList(name === "ol", start >= 0 && start < 1e6 ? start : 1);
    } else if (name === "li") out.openItem();
    else if (name === "pre") out.openPre();
    else if (name === "table") out.openTable();
    else if (name === "tr") out.openRow();
    else if (name === "td" || name === "th") {
      const span = Number.parseInt(tag.attributes.get("colspan") ?? "1", 10);
      out.openCell(span > 1 && span <= 20 ? span : 1);
    } else if (BLOCKS.has(name)) out.break(SPACED.has(name) ? 2 : 1);
  };

  const closed = (name: string): void => {
    if (/^h[1-6]$/.test(name)) out.closeHeading();
    else if (name === "ul" || name === "ol") out.closeList();
    else if (name === "li") out.closeItem();
    else if (name === "pre") out.closePre();
    else if (name === "table") out.closeTable();
    else if (name === "tr") out.closeRow();
    else if (name === "td" || name === "th") out.closeCell();
    else if (BLOCKS.has(name)) out.break(SPACED.has(name) ? 2 : 1);
  };

  const popTo = (index: number): void => {
    while (open.length > index) {
      const element = open.pop();
      if (!element) return;
      counts.set(element.name, (counts.get(element.name) ?? 1) - 1);
      if (element.drops) dropping -= 1;
      else if (dropping === 0) closed(element.name);
    }
  };

  const findOpen = (names: Set<string>, within: Set<string> | null): number => {
    const last = Math.max(0, open.length - MAX_WALK);
    for (let index = open.length - 1; index >= last; index -= 1) {
      if (names.has(open[index].name)) return index;
      if (within?.has(open[index].name)) return -1;
    }
    return -1;
  };

  const closeImplied = (name: string): void => {
    if ((counts.get("p") ?? 0) > 0) {
      const paragraph = findOpen(PARAGRAPH.closes, PARAGRAPH.within);
      if (paragraph >= 0) popTo(paragraph);
    }
    const rule = IMPLIED[name];
    const index = rule ? findOpen(rule.closes, rule.within) : -1;
    if (index >= 0) popTo(index);
  };

  const onStart = (tag: Tag): void => {
    const { name } = tag;
    const foreign = (counts.get("svg") ?? 0) + (counts.get("math") ?? 0) > 0;
    if (foreign && tag.selfClosing) return;
    if (BLOCKS.has(name) || IMPLIED[name]) closeImplied(name);
    if (VOID.has(name)) {
      if (dropping === 0 && name === "br") out.break(1);
      if (dropping === 0 && name === "hr") out.break(2);
      return;
    }
    if (dropForms && name === "form") droppedForm = true;
    const drops = DROPPED.has(name) || (dropForms && name === "form") || isHidden(tag);
    if (dropping === 0 && !drops) opened(tag);
    open.push({ name, drops });
    counts.set(name, (counts.get(name) ?? 0) + 1);
    if (drops) dropping += 1;
  };

  const onEnd = (name: string): void => {
    if (name === "br" && dropping === 0) out.break(1);
    if ((counts.get(name) ?? 0) === 0) return;
    // A stray `</div>` in a cell must not close the table around it.
    const index = findOpen(new Set([name]), TABLE_PARTS.has(name) || DROPPED.has(name) ? null : TABLE_PARTS);
    if (index >= 0) popTo(index);
  };

  let at = 0;
  while (at < html.length && !out.full && tags < MAX_TAGS) {
    const next = html.indexOf("<", at);
    const textEnd = next < 0 ? html.length : next;
    if (textEnd > at && dropping === 0) out.text(html.slice(at, textEnd));
    if (next < 0) break;
    tags += 1;
    const code = html.charCodeAt(next + 1);
    if (isLetter(code)) {
      const tag = readTag(html, next + 1);
      at = tag.end;
      const foreign = (counts.get("svg") ?? 0) > 0 && tag.selfClosing;
      if (!RAW.has(tag.name) || foreign) {
        onStart(tag);
        continue;
      }
      let close = lower.indexOf(`</${tag.name}`, at);
      while (close >= 0 && isLetter(html.charCodeAt(close + tag.name.length + 2))) {
        close = lower.indexOf(`</${tag.name}`, close + 2);
      }
      const inner = html.slice(at, close < 0 ? html.length : close);
      if (tag.name === "title" && !title && dropping === 0) title = plainLine(inner);
      if (close < 0) break;
      at = readTag(html, close + 2).end;
    } else if (code === 47 && isLetter(html.charCodeAt(next + 2))) {
      const tag = readTag(html, next + 2);
      at = tag.end;
      onEnd(tag.name);
    } else if (html.startsWith("<!--", next)) {
      const close = html.indexOf("-->", next + 2);
      at = close < 0 ? html.length : close + 3;
    } else if (code === 33 || code === 63 || code === 47) {
      const close = html.indexOf(">", next + 2);
      at = close < 0 ? html.length : close + 1;
    } else {
      if (dropping === 0) out.text("<");
      at = next + 1;
    }
  }
  popTo(0);
  return { title, text: capText(out.result(), maxBytes), droppedForm };
}

export function htmlToText(html: string, maxBytes = MAX_TEXT_BYTES): Page {
  const { title, text, droppedForm } = convert(html, true, maxBytes);
  if (!droppedForm || text.length >= 200) return { title, text };
  // Some sites put the whole page in one form. Fields and buttons still stay out.
  const whole = convert(html, false, maxBytes);
  return whole.text.length > text.length * 2 ? { title: whole.title, text: whole.text } : { title, text };
}
