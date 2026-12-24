import { onApple } from "@cocoon/kit";

/** What is read from a key press while a shortcut is being changed. */
export interface Pressed {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export type Refusal = "alone" | "reserved";

const MODIFIERS = new Set(["Meta", "Control", "Alt", "Shift", "AltGraph", "CapsLock", "Fn", "Dead", "Process", "Unidentified"]);

/** Kept for the system, the browser or the text itself; `Shift+Enter` makes a new line. */
const RESERVED = new Set([
  "Mod+C", "Mod+V", "Mod+X", "Mod+A", "Mod+Q", "Mod+W", "Mod+R", "Mod+T", "Mod+H", "Mod+M", "Mod+L", "Mod+B", "Mod+I", "Mod+U",
  "Mod+Space", "Mod+Tab", "Mod+Shift+T", "Mod+Shift+N", "Mod+Shift+W", "Mod+Shift+V", "Alt+F4", "Shift+Enter", "F5",
]);

/** « Mod+Shift+Z », or null while only modifiers are down. */
export function keysOf(press: Pressed, mac = onApple()): string | null {
  if (MODIFIERS.has(press.key)) return null;
  const parts: string[] = [];
  if (mac ? press.metaKey : press.ctrlKey) parts.push("Mod");
  if (mac && press.ctrlKey) parts.push("Ctrl");
  if (!mac && press.metaKey) parts.push("Meta");
  if (press.altKey) parts.push("Alt");
  if (press.shiftKey) parts.push("Shift");
  parts.push(nameOf(press));
  return parts.join("+");
}

/** Alt and Shift change the character: the place of the key is read instead. */
function nameOf({ key, code }: Pressed): string {
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  const place = /^(?:Key([A-Z])|Digit(\d))$/.exec(code);
  if (place) return place[1] ?? place[2];
  if (key === " ") return "Space";
  return key.length === 1 ? key.toUpperCase() : key;
}

/** Why these keys cannot serve, or null. Only « send » may be Enter alone. */
export function refusalOf(id: string, keys: string): Refusal | null {
  if (RESERVED.has(keys)) return "reserved";
  if (id === "send" && keys === "Enter") return null;
  if (/^(Meta|Ctrl)\+/.test(keys)) return "reserved";
  if (/^(Mod|Alt)\+/.test(keys) || /^F\d+$/.test(keys)) return null;
  return "alone";
}

export function takenBy(shortcuts: Record<string, string>, id: string, keys: string): string | null {
  return Object.keys(shortcuts).find((other) => other !== id && shortcuts[other] === keys) ?? null;
}
