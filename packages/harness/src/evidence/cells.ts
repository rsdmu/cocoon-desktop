import type { Lang, Quantity } from "../types.js";
import { facts } from "./facts.js";

/** The value of a cell that holds one amount and nothing else. */
export function cell(raw: string, lang: Lang): Quantity | undefined {
  const text = raw.replace(/\*/g, "").trim();
  if (!/\d/.test(text) || text.length > 40) return undefined;
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return { n: Number(text) };
  const [only, second] = facts(text, lang, "source");
  return only?.value && !second && only.raw.length >= text.length ? only.value : undefined;
}
