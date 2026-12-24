import { decodeEntities } from "./characters.js";

const NO_ATTRIBUTES: ReadonlyMap<string, string> = new Map();

export interface Tag {
  name: string;
  attributes: ReadonlyMap<string, string>;
  selfClosing: boolean;
  /** Index just after `>`; the length of the page when the tag never ends. */
  end: number;
}

const isSpace = (code: number): boolean => code === 32 || (code >= 9 && code <= 13);
export const isLetter = (code: number): boolean => (code >= 97 && code <= 122) || (code >= 65 && code <= 90);

/** Reads the tag whose name starts at `from`. The first value of an attribute wins, as in a browser. */
export function readTag(html: string, from: number): Tag {
  const length = html.length;
  let at = from;
  const word = (stops: string): string => {
    const start = at;
    while (at < length && !isSpace(html.charCodeAt(at)) && !stops.includes(html[at])) at += 1;
    return html.slice(start, at);
  };
  const name = word("/>").toLowerCase();
  let attributes: Map<string, string> | null = null;
  let selfClosing = false;
  while (at < length) {
    const char = html[at];
    if (char === ">") return { name, attributes: attributes ?? NO_ATTRIBUTES, selfClosing, end: at + 1 };
    if (char === "/" || isSpace(html.charCodeAt(at))) {
      selfClosing = char === "/";
      at += 1;
      continue;
    }
    selfClosing = false;
    const start = at;
    at += 1;
    word("/>=");
    const key = html.slice(start, at).toLowerCase();
    while (at < length && isSpace(html.charCodeAt(at))) at += 1;
    let value = "";
    if (html[at] === "=") {
      at += 1;
      while (at < length && isSpace(html.charCodeAt(at))) at += 1;
      const quote = html[at];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, at + 1);
        value = html.slice(at + 1, close < 0 ? length : close);
        at = close < 0 ? length : close + 1;
      } else {
        value = word(">");
      }
    }
    attributes ??= new Map();
    if (!attributes.has(key)) attributes.set(key, value);
  }
  return { name, attributes: attributes ?? NO_ATTRIBUTES, selfClosing, end: length };
}

export function isHidden({ name, attributes }: Tag): boolean {
  if (attributes.size === 0) return false;
  if (attributes.has("hidden") && name !== "body") return true;
  if (attributes.get("aria-hidden")?.trim().toLowerCase() === "true") return true;
  if (attributes.get("role")?.trim().toLowerCase() === "navigation") return true;
  const style = attributes.get("style");
  if (!style) return false;
  const rules = `;${decodeEntities(style.slice(0, 5000)).replace(/\s+/g, "").toLowerCase()}`;
  return /;(?:display:none|visibility:(?:hidden|collapse)|opacity:0(?:\.0*)?(?:[;!]|$)|font-size:0(?:[;!a-z]|$))/.test(rules);
}
