const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
/** « Best regards », « Merci! », « Bien à vous », « Veuillez agréer … »: words that close, whatever stands after them. */
const CLOSES = /^(?:(?:(?:with|avec|in|d'|all|the|my|mes|nos|very|so|best|kind|kindest|warm|warmest|bien|tres|meilleures?|sinceres?|cordiales?|regards?|wishes|cheers|thanks?|many|much|again|encore|advance|avance|sincerely|respectfully|cordially|yours|truly|faithfully|take|care|love|merci|beaucoup|cordialement|amicalement|amities|respectueusement|sincerement|salutations|distinguees|remerciements|you|a|vous|toi|bientot|au|plaisir|bonne|journee|soiree)(?:[\s.!]+|$|(?<=')))+|(?:veuillez|recevez|agreez|je vous|nous vous|en vous|dans l'attente|looking forward|hoping)\b.*)$/;
const isClosing = (words: string): boolean => CLOSES.test(plain(words).replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""));
/** « Ana Roy », in « **Ana Roy**, Director » or « — Ana Roy (elle) »: words with a capital, up to what one does. */
const PERSON = /^([\s*_–—-]*)(\p{Lu}[\p{L}'’.-]*(?: (?:(?:de|du|des|la|le|van|von|el|al|bin|di) )*\p{Lu}[\p{L}'’.-]*){0,4})(?=[\s*_]*(?:$|[,|(–—:]|- |\d))/u;

/** Who signs: `from` is where the name starts in the signature. Under « Kind regards », over « Director »; of one line alone, whatever it says. Null when nobody can tell. */
function signerIn(signature: string): { from: number; name: string } | null {
  let start = 0;
  const own: Array<{ from: number; line: string }> = [];
  for (const line of signature.split("\n")) {
    // « Thanks, Ana »
    const comma = line.indexOf(",") + 1;
    const from = comma && isClosing(line.slice(0, comma)) ? comma + line.slice(comma).search(/\S|$/) : 0;
    if (line.slice(from).trim() && !isClosing(line.slice(from))) own.push({ from: start + from, line: line.slice(from) });
    start += line.length + 1;
  }
  for (const { from, line } of own) {
    const [, before = "", name] = PERSON.exec(line) ?? [];
    if (name) return { from: from + before.length, name };
  }
  return own.length === 1 ? { from: own[0]!.from + own[0]!.line.search(/\S/), name: own[0]!.line.trim() } : null;
}
export const signerOf = (signature: string): string => signerIn(signature)?.name ?? "";
/** The same signature, with this name; null when nobody can tell which words are the one of before. */
export function signedAs(signature: string, name: string): string | null {
  const lines = signature.split("\n");
  if (lines.some((line) => plain(PERSON.exec(line)?.[2] ?? "") === plain(name))) return signature;
  const signer = signerIn(signature);
  if (signer) return signature.slice(0, signer.from) + name + signature.slice(signer.from + signer.name.length);
  return lines.every((line) => !line.trim() || isClosing(line)) ? [signature.trim(), name].filter(Boolean).join("\n") : null;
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
