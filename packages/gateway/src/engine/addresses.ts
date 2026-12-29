/** Email addresses in the words of a person or of a file. One that cannot be used is told, and never cut to what is left of it: « sean.o'brien@… » is not « brien@… ». */

/** What the mail services take. */
const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
export const isAddress = (text: string): boolean => text.length <= 254 && ADDRESS.test(text);

/** All that stands around a « @ », in any letters. */
const TOKEN = /(?<![\p{L}\p{M}\p{N}._%+&'’!#$*/=?^`{|}~-])[\p{L}\p{M}\p{N}._%+&'’!#$*/=?^`{|}~-]+@[\p{L}\p{M}\p{N}.-]*[\p{L}\p{M}\p{N}]/gu;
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

export function addressesAt(text: string): Found[] {
  return [...text.matchAll(TOKEN)].map(({ 0: whole, index }) => {
    // « 'ana@…' », « --ana@… », « *ana@…* », « cc/ana@… »
    let start = /^[^\p{L}\p{N}_]*(?:(?:to|b?cc|cci|à|mailto|e-?mail|courriel)[=/|])?/iu.exec(whole)![0].length;
    const elided = ELIDED.exec(whole.slice(start))?.[0] ?? "";
    if (elided && (!/^d/i.test(elided) || OF.test(text.slice(0, index)))) start += elided.length;
    const said = whole.slice(start);
    const address = said.replace(/’/g, "'");
    return { said, address: isAddress(address) ? address : null, index: index + start, end: index + whole.length };
  });
}

export const addressesIn = (text: string): string[] => [...new Set(addressesAt(text).flatMap(({ address }) => address ?? []))];
/** The first one that cannot be used, as it is written. */
export const badAddressIn = (text: string): string | null => addressesAt(text).find(({ address }) => !address)?.said ?? null;

/** The addresses of « To » and « Cc »: « Roy, Ana <ana@…> », « ana@…, luc@… ». `bad`: an entry that gives none, or one that cannot be used. */
export function addressesOf(entries: readonly string[]): { people: string[]; bad: string | null } {
  const people: string[] = [];
  let bad: string | null = null;
  for (const entry of entries.map((one) => one.trim()).filter(Boolean)) {
    const angled = [...entry.matchAll(/<([^<>]*)>/g)].map(([, one]) => one!.trim());
    const parts = angled.length ? angled : entry.split(/[,;]/).map((one) => one.trim()).filter(Boolean);
    for (const part of parts) {
      const plain = part.replace(/’/g, "'");
      const found = isAddress(plain) ? [plain] : badAddressIn(part) ? [] : addressesIn(part);
      if (found.length) people.push(...found);
      else bad ??= part;
    }
  }
  return { people, bad };
}
