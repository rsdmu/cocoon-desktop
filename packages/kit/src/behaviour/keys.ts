/**
 * The keys of an act, written once (`Mod+S`, `Shift+Enter`, `/`; two ways are parted by a space)
 * and shown as this computer writes them: ⌘S on an Apple computer, Ctrl+S elsewhere, Maj in French.
 */
interface Writing { mac?: boolean; french?: boolean }

const MAC: Record<string, string> = { Mod: "⌘", Meta: "⌘", Control: "⌃", Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Backspace: "⌫", Delete: "⌦" };
const SIGNS: Record<string, string> = { Enter: "↵", ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" };

export const onApple = () =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");

/** How numbers and dates are written. The one place that knows the country. */
export const tagOf = (language: "en" | "fr") => (language === "fr" ? "fr-CA" : "en-CA");

/** The kit asks the page, not the store: it also stands in the Word pane and in tests. */
export const pageLocale = () => tagOf(typeof document !== "undefined" && document.documentElement.lang.startsWith("fr") ? "fr" : "en");

const ways = (keys: string) => keys.split(/\s+/).filter(Boolean);
/** `Mod++` is Mod and the plus key. */
const partsOf = (way: string) => way.split(/\+(?=.)/);

/** Of two ways to press it, the one of this computer. */
function mine(keys: string, mac: boolean): string[] {
  const all = ways(keys);
  const own = all.find((way) => /\bMod\b/.test(way) || /\bMeta\b/.test(way) === mac) ?? all[0] ?? "";
  return own ? partsOf(own) : [];
}

export function showKeys(keys: string, { mac = onApple(), french = pageLocale() === "fr-CA" }: Writing = {}): string {
  const elsewhere: Record<string, string> = {
    Mod: "Ctrl",
    Control: "Ctrl",
    Meta: "Win",
    Shift: french ? "Maj" : "Shift",
    Delete: french ? "Suppr" : "Del",
    Backspace: french ? "Retour arrière" : "Backspace",
    Escape: french ? "Échap" : "Esc",
    Space: french ? "Espace" : "Space",
  };
  const names = mine(keys, mac).map((part) => {
    const known = (mac && MAC[part]) || SIGNS[part] || elsewhere[part];
    return known ?? (part.length === 1 ? part.toUpperCase() : part);
  });
  return names.join(mac ? "" : "+");
}

/** The same keys, as `aria-keyshortcuts` wants them. */
export function ariaKeys(keys: string, mac = onApple()): string {
  return ways(keys).map((way) => partsOf(way).map((part) => (part === "Mod" ? (mac ? "Meta" : "Control") : part === "Ctrl" ? "Control" : part)).join("+")).join(" ");
}

type KeyPress = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"> & { code?: string };

/**
 * An accent or a word is being composed: every key belongs to it. Safari ends the word just before
 * the Enter that chose it, and only the number 229 still tells that this Enter was not for the page.
 */
export const isComposing = (event: Pick<KeyboardEvent, "isComposing" | "keyCode">): boolean => event.isComposing || event.keyCode === 229;

/** The letter of a key: on a Russian, a Greek or an Arabic keyboard, the Latin one of the same place, as for ⌘C. */
export function letterOf({ key, code }: Pick<KeyPress, "key" | "code">): string {
  const other = key.length === 1 && /\p{L}/u.test(key) && !/\p{Script=Latin}/u.test(key);
  return (other && /^Key([A-Z])$/.exec(code ?? "")?.[1]?.toLowerCase()) || key;
}

/** Is this press one of these keys? Every modifier counts: Mod+S is not Mod+Shift+S. */
export function matchKeys(event: KeyPress, keys: string, mac = onApple()): boolean {
  return ways(keys).some((way) => {
    const parts = partsOf(way);
    const key = parts[parts.length - 1] ?? "";
    const held = new Set(parts.slice(0, -1));
    const meta = held.has("Meta") || (held.has("Mod") && mac);
    const control = held.has("Control") || held.has("Ctrl") || (held.has("Mod") && !mac);
    if (event.metaKey !== meta || event.ctrlKey !== control) return false;
    const pressed = event.key === " " ? "Space" : letterOf(event);
    const letter = /^[a-z0-9]$/i.test(key);
    const signs = key.length === 1 && !letter;
    // `?` or `/` may need Shift or Alt on some keyboards (`/` on a French one): the sign itself is enough.
    if (!signs && (event.altKey !== held.has("Alt") || event.shiftKey !== held.has("Shift"))) return false;
    if (pressed.toLowerCase() === key.toLowerCase()) return true;
    // Alt and Shift change the character: the place of the key answers then.
    if (!letter || !(event.altKey || event.shiftKey)) return false;
    return event.code === `Key${key.toUpperCase()}` || event.code === `Digit${key}`;
  });
}
