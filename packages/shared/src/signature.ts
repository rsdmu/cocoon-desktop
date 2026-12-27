const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
/** After the name: nothing, or what one does. */
const AFTER = /^[^\p{L}\p{N}]*$|^\s*[,|(–—-]/u;

/** Does this text end with that name, as one signs? « Al » is not in « also », and « Call Marie » is not signed Marie. */
export function isSigned(text: string, name: string): boolean {
  const own = plain(name);
  if (!own) return true;
  return text.split("\n").filter((line) => line.trim()).slice(-4).some((line) => {
    // « Thank you, Ana Roy » on one line is signed too.
    const words = plain(line).replace(/^[^\p{L}\p{N}]+/u, "");
    const at = words.startsWith(own) ? 0 : words.lastIndexOf(`, ${own}`) + 2;
    return words.startsWith(own, at) && (at === 0 || at > 2) && AFTER.test(words.slice(at + own.length));
  });
}
