/** Email addresses in the words of a person or of a file. One that cannot be used is told, and never cut to what is left of it: « sean.o'brien@… » is not « brien@… ». */

/** What the mail services take. */
const ADDRESS = /^(?!\.|[^@]*\.[.@])[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
export const isAddress = (text: string): boolean => text.length <= 254 && ADDRESS.test(text);

/** What never stands inside an address: a space, a comma, brackets, quotes. */
const CHUNK = /[^\s,;:<>()[\]"«»“”\\]+/g;
const DOMAIN = /^[\p{L}\p{M}\p{N}.-]*[\p{L}\p{M}\p{N}]/u;
/** « L'adresse d'ana@… », « parce qu'ana@… »: of the sentence. In « à d'amour@… » it is the name. */
const ELIDED = /^(?:lorsqu|puisqu|jusqu|qu|d)['’]/i;
const OF = /(?:^|[^\p{L}])(?:adresses?|courriels?|comptes?|bo[iî]tes?|r[ée]ponses?|celle|celui)\s*$/iu;

export interface Found {
  /** As it is written. */
  said: string;
  /** Null when it cannot be used. */
  address: string | null;
  index: number;
  end: number;
}

/** Every « @ » of a text, and the address around it. « ana@…/bo@… » holds two. */
export function addressesAt(text: string): Found[] {
  const out: Found[] = [];
  for (const { 0: chunk, index } of text.matchAll(CHUNK)) {
    let from = 0;
    for (let at = chunk.indexOf("@"); at >= 0; at = chunk.indexOf("@", from)) {
      const domain = DOMAIN.exec(chunk.slice(at + 1))?.[0] ?? "";
      const end = at + 1 + domain.length;
      // « 'ana@…' », « --ana@… », « *ana@…* », « /bo@… », « cc/ana@… »
      let start = from + /^[^\p{L}\p{N}_]*(?:(?:to|b?cc|cci|à|mailto|e-?mail|courriel)[=/|])?/iu.exec(chunk.slice(from, at))![0].length;
      const elided = ELIDED.exec(chunk.slice(start, at))?.[0] ?? "";
      if (elided && (!/^d/i.test(elided) || OF.test(text.slice(0, index + start)))) start += elided.length;
      const said = chunk.slice(start, end);
      const address = said.replace(/’/g, "'");
      // « @marie » and « 2 @ 5 $ » are no addresses; « ana @ acme.com » is one, that cannot be used.
      const apart = /^\s*[\p{L}\p{N}-]+\.\p{L}{2,}/u.exec(text.slice(index + end))?.[0] ?? "";
      if (start < at || domain.includes(".")) out.push({ said, address: isAddress(address) ? address : null, index: index + start, end: index + end });
      else if (apart) out.push({ said: `${/\S*\s*$/.exec(text.slice(0, index + start))![0]}${said}${apart}`, address: null, index: index + start, end: index + end });
      from = end;
    }
  }
  return out;
}

export const addressesIn = (text: string): string[] => [...new Set(addressesAt(text).flatMap(({ address }) => address ?? []))];
/** The first one that cannot be used, as it is written. */
export const badAddressIn = (text: string): string | null => addressesAt(text).find(({ address }) => !address)?.said ?? null;

/** The addresses of « To » and « Cc »: « "Roy, Ana" <ana@…>, luc@… ». `bad`: a part that gives none, or one that cannot be used. */
export function addressesOf(entries: readonly string[]): { people: string[]; bad: string | null } {
  const people: string[] = [];
  let bad: string | null = null;
  const take = (part: string): void => {
    const plain = part.trim().replace(/’/g, "'");
    if (!plain) return;
    const found = isAddress(plain) && plain.indexOf("@") === plain.lastIndexOf("@") ? [plain] : badAddressIn(part) ? [] : addressesIn(part);
    if (found.length) people.push(...found);
    else bad ??= badAddressIn(part) ?? part.trim();
  };
  for (const part of entries.flatMap((entry) => entry.match(/(?:"[^"]*"|<[^<>]*>|[^",;<])+/g) ?? [])) {
    // The name in front of « <…> » may hold the address of before; what stands after it is somebody else.
    const angled = /^[^<]*<([^<>]*)>/.exec(part);
    take(angled ? angled[1]!.trim() || part : part);
    if (angled) take(part.slice(angled[0].length));
  }
  return { people, bad };
}
