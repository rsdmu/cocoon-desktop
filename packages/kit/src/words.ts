import { useSyncExternalStore } from "react";

/** The words of one area, in every language it speaks, with the same keys. `{n}` is filled from the values. */
export type Words<K extends string = string> = { en: Record<K, string>; fr: Record<K, string> };
export type Language = keyof Words;
export type T<K extends string> = (key: K, values?: Record<string, string | number>) => string;

/** `const chatWords = words({ en: {…}, fr: {…} })`: a key missing in French does not compile. */
export function words<K extends string>(both: { en: Record<K, string>; fr: Record<NoInfer<K>, string> }): Words<K> {
  return both;
}

export function translate<K extends string>(area: Words<K>, language: Language): T<K> {
  return (key, values) => {
    const text = area[language][key];
    return values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole)) : text;
  };
}

const read = (): Language => (document.documentElement.lang.startsWith("fr") ? "fr" : "en");

function watch(tell: () => void): () => void {
  const observer = new MutationObserver(tell);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  return () => observer.disconnect();
}

/** The language of the page, as `<html lang>` says it: the kit asks nothing else of the product. */
export const usePageLanguage = (): Language => useSyncExternalStore(watch, read, () => "en");

/** The few words the kit says by itself: « Close », « More », « Show the password ». */
export function useKitWords<K extends string>(area: Words<K>): T<K> {
  return translate(area, usePageLanguage());
}
