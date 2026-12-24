/** « @ » or « / » being written: where it starts, and what follows it. */
export interface Trigger {
  kind: "mention" | "command";
  start: number;
  query: string;
}

const LONGEST = 80;

/** « @ » opens after a space, so that a courriel address does not; « / » only at the very start. */
export function findTrigger(text: string, caret: number): Trigger | null {
  const before = text.slice(0, caret);
  const command = /^\s*\/([^\s/]*)$/.exec(before);
  if (command) return { kind: "command", start: before.length - command[1].length - 1, query: command[1] };
  const mention = /(?:^|[\s(«“"'])@([^\s@]*)$/.exec(before);
  if (mention) return { kind: "mention", start: before.length - mention[1].length - 1, query: mention[1] };
  return null;
}

/** An open list goes on while the caret stays behind its sign, spaces included: names have some. */
export function followTrigger(open: Trigger, text: string, caret: number): Trigger | null {
  if (text[open.start] !== (open.kind === "mention" ? "@" : "/") || caret <= open.start) return null;
  const query = text.slice(open.start + 1, caret);
  if (query.length > LONGEST || /\n|^\s/.test(query)) return null;
  return { ...open, query };
}

/** The words without the sign and what follows it. */
export function withoutTrigger(text: string, trigger: Trigger): { text: string; caret: number } {
  const after = text.slice(trigger.start + 1 + trigger.query.length);
  const before = text.slice(0, trigger.start);
  return { text: before + (/\s$/.test(before) || !before ? after.replace(/^ /, "") : after), caret: before.length };
}

const plain = (text: string): string => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Every word of the query is somewhere in the name, accents aside. */
export function matches(name: string, query: string): boolean {
  const where = plain(name);
  return plain(query).split(/\s+/).every((word) => where.includes(word));
}

const FILE = /^[^/]+\.(docx?|xlsx?|pptx?|pdf|md|txt|csv|eml|png|jpe?g|gif|webp|heic|tiff?|zip|odt|ods|odp|rtf)$/i;

/** An address of the web, written whole or not; null when it is something else. */
export function webAddress(query: string): URL | null {
  const text = query.trim();
  if (/\s/.test(text) || FILE.test(text) || !/^(https?:\/\/)?[\p{L}\d-]+(\.[\p{L}\d-]+)*\.\p{L}{2,}(:\d+)?([/?#].*)?$/iu.test(text)) return null;
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

const COPIED = [
  "boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth",
  "borderBottomWidth", "borderLeftWidth", "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "tabSize",
] as const;

/** Where a character of the field stands in the window: a hidden twin of the field is measured. */
export function caretRect(field: HTMLTextAreaElement, index: number): DOMRect {
  const twin = document.createElement("div");
  const style = getComputedStyle(field);
  for (const name of COPIED) twin.style[name] = style[name];
  Object.assign(twin.style, { position: "absolute", top: "0", left: "0", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "anywhere" });
  twin.textContent = field.value.slice(0, index);
  const mark = document.createElement("span");
  mark.textContent = field.value[index] || ".";
  twin.append(mark);
  document.body.append(twin);
  const box = field.getBoundingClientRect();
  const rect = new DOMRect(box.left + mark.offsetLeft, box.top + mark.offsetTop - field.scrollTop, 1, mark.offsetHeight);
  twin.remove();
  return rect;
}
