import { hoursInFrench } from "../evidence/hours.js";
import type { Brief, Lang } from "../types.js";

const NB = "\u00a0";
const SP = "[ \\t\\u00a0\\u202f]";
/** Never touched: code, addresses, table rules. */
const KEEP = /(```[\s\S]*?(?:```|$)|`[^`\n]*`|https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|^[ \t]*\|?[ \t:|-]*-{3,}[ \t:|-]*$)/m;
const re = (source: string, flags = "g"): RegExp => new RegExp(source.replaceAll("~", SP), flags);

/** « 1,234.50 » → « 1 234,50 ». Only where the English form is certain. */
const toFrench = (n: string): string => n.replace(/,(?=\d{3})/g, NB).replace(/\.(?=\d+$)/, ",");
const toEnglish = (n: string): string => n.replace(re("~", "g"), ",").replace(/,(?=\d{1,2}$)/, ".");
const EN_NUMBER = "\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?";
const FR_NUMBER = "\\d{1,3}(?:~\\d{3})+(?:,\\d{1,2})?|\\d+(?:,\\d{1,2})?";

const hour24 = (h: string, half: string): number => (Number(h) % 12) + (/p/i.test(half) ? 12 : 0);
const clockFr = (h: number, m: string | undefined): string => `${h}${NB}h${m && m !== "00" ? NB + m : ""}`;
const clockEn = (h: number, m: string | undefined): string => `${h % 12 || 12}:${m ?? "00"} ${h < 12 ? "a.m." : "p.m."}`;

const FRENCH: Array<[RegExp, (...g: string[]) => string]> = [
  [re("(?<![\\w$])\\$~?(" + EN_NUMBER + ")(?![\\d,.]*\\d)(?!~*(?:k|M|G|millions?|milliards?|billions?)(?!\\p{L}))", "gu"), (_, n) => `${toFrench(n)}${NB}$`],
  [re("(?<![\\d,.])(" + EN_NUMBER + ")~*([$%€])(?!\\d)"), (_, n, sign) => `${toFrench(n)}${NB}${sign}`],
  [re("(?<=\\d)~*([$%€])(?![\\d\\w])"), (_, sign) => NB + sign],
  [/(?<![\d,.])(\d{1,3}(?:,\d{3})+\.\d+|\d{1,3}(?:,\d{3}){2,})(?![\d,]*\d)/g, (_, n) => toFrench(n)],
  [re("(?<![\\d:])(\\d{1,2})(?::([0-5]\\d))?~*([ap])\\.?~?m\\b\\.?", "gi"), (_, h, m, half) => clockFr(hour24(h, half), m)],
  [re("(?<![\\d:.,])([01]?\\d|2[0-3]):([0-5]\\d)(?![\\d:])"), (_, h, m) => clockFr(Number(h), m)],
  [re("(?<![\\p{L}\\p{N}])([01]?\\d|2[0-3])~*[hH](?:~*([0-5]\\d))?(?![\\p{L}\\p{N}])", "gu"), (_, h, m) => clockFr(Number(h), m)],
  [re("(?<=\\d)~(?=\\d{3}(?!\\d))"), () => NB],
  [/(^|[\s(\[])"(?=\S)([^"\n]*[^\s"])"/gm, (_, before, inside) => `${before}«${inside}»`],
  [re("«~*"), () => `«${NB}`],
  [re("~*»"), () => `${NB}»`],
  [re("(?<=\\S)~+([;?!])(?!\\[)"), (_, sign) => sign],
  [re("(?<=[\\p{L}\\p{N}»)\\]’'\"%$*_])~*:(?=[\\s*_]|$)", "gmu"), () => `${NB}:`],
  [/(?<=\p{L})'(?=\p{L})/gu, () => "’"],
];

const ENGLISH: Array<[RegExp, (...g: string[]) => string]> = [
  [re("(?<![\\d,.$])(" + FR_NUMBER + ")~*\\$(?!\\d)"), (_, n) => `$${toEnglish(n)}`],
  [re("(?<=\\d)~+%"), () => "%"],
  [re("(?<![\\d\\w])([01]?\\d|2[0-3])~*h~*([0-5]\\d)(?!\\w)"), (_, h, m) => clockEn(Number(h), m)],
  [re("(?<=[\\p{L}\\p{N}.)\"”’])~+([;:?!])(?=\\s|$)", "gmu"), (_, sign) => sign],
];

/** The signs, spaces, amounts and hours of the language, as the OQLF has them for French. Running it twice changes nothing. */
export function typography(text: string, lang: Lang): string {
  const rules = lang === "fr" ? FRENCH : ENGLISH;
  return text.normalize("NFC").split(new RegExp(KEEP.source, "gm"))
    .map((part, i) => (i % 2 ? part : rules.reduce((t, [find, by]) => t.replace(find, by), part)))
    .join("");
}

/** The same for a work, whose sources say which figures are hours: « ouvre à 8.20 » is « ouvre à 8 h 20 ». */
export function styled(text: string, { task, sources, pairs = [] }: Brief): string {
  const own = typography(text, task.out);
  return task.out === "fr" && task.kind === "translate" ? hoursInFrench(own, [...sources, ...pairs.map(({ source }) => ({ text: source }))].map((one) => one.text)) : own;
}
