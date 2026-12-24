/** The few words the kit says by itself, in the language of the page. */
const WORDS = {
  close: { en: "Close", fr: "Fermer" },
  back: { en: "Back", fr: "Retour" },
  more: { en: "More", fr: "Plus" },
  views: { en: "Views", fr: "Vues" },
  messages: { en: "Messages", fr: "Messages" },
  others: { en: "{n} more", fr: "{n} de plus" },
} as const;

export function say(word: keyof typeof WORDS, n?: number): string {
  const text = WORDS[word][document.documentElement.lang.startsWith("fr") ? "fr" : "en"];
  return n === undefined ? text : text.replace("{n}", String(n));
}
