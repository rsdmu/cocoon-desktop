import { blockText, type Block, type LocaleCode } from "@cocoon/shared";
import { tagOf } from "@cocoon/kit";

const FR = /(?:^|[^\p{L}])(le|la|les|des|du|un|une|et|est|sont|pour|dans|que|qui|nous|vous|avec|sur|par|ce|cette|au|aux|pas|votre|notre|d|l|qu)(?=[^\p{L}]|$)/giu;
const EN = /(?:^|[^\p{L}])(the|of|and|to|is|are|for|in|that|we|you|with|by|this|not|your|our|be|was|has|have|from|it)(?=[^\p{L}]|$)/giu;

const seen = new WeakMap<Block, [fr: number, en: number]>();

function score(block: Block): [number, number] {
  let s = seen.get(block);
  if (!s) {
    const text = blockText(block).slice(0, 2000);
    s = [text.match(FR)?.length ?? 0, text.match(EN)?.length ?? 0];
    seen.set(block, s);
  }
  return s;
}

/** The language the words are written in, for the spelling and the voice. Not that of the interface. */
export function languageOf(blocks: Block[], fallback: LocaleCode): string {
  let fr = 0;
  let en = 0;
  for (const block of blocks) {
    const [f, e] = score(block);
    fr += f;
    en += e;
    if (fr + en > 400) break;
  }
  const code = fr + en < 3 || fr === en ? fallback : fr > en ? "fr" : "en";
  return tagOf(code);
}

/** Only for a passage that is clearly in the other language than its document. */
export function blockLanguage(block: Block, doc: string): string | undefined {
  const [fr, en] = score(block);
  if (Math.abs(fr - en) < 4 || Math.min(fr, en) * 3 > Math.max(fr, en)) return undefined;
  const own = tagOf(fr > en ? "fr" : "en");
  return own === doc ? undefined : own;
}
