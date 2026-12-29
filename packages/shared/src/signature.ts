const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
/** « Ana Roy », in « Ana Roy, Director ». */
const NAME = /[^\s,|–—(](?:[^,|–—(\n]*[^\s,|–—(\n])?/u;
const lineOf = (signature: string): number => signature.split("\n").findIndex((line) => NAME.test(line) && !/[,:]\s*$/.test(line));
/** Who signs: the name in a signature, under « Kind regards, » and over « Director ». */
export const signerOf = (signature: string): string => NAME.exec(signature.split("\n")[lineOf(signature)] ?? "")?.[0] ?? "";
/** The same signature, with this name. */
export function signedAs(signature: string, name: string): string {
  const at = lineOf(signature);
  return at < 0 ? [signature.trim(), name].filter(Boolean).join("\n") : signature.split("\n").map((line, i) => (i === at ? line.replace(NAME, () => name) : line)).join("\n");
}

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
