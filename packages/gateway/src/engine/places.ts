import type { Block } from "@cocoon/shared";
import { figuresIn, type Figure } from "./itself.js";

/**
 * « $120 for members and $80 for others », when it was the reverse: each figure is still there, and says another thing.
 * A model that writes a letter again may also turn its sentences round, which is right. So the words beside a figure
 * decide: those of now are the words of another figure of before, more than its own.
 */
export function misplaced(before: Block[], after: Block[], changed: ReadonlySet<string>): string[] {
  const known = figuresIn(before);
  const wordsOf = ({ near, head }: Figure): Set<string> => new Set([...near, ...head]);
  const shared = (now: Figure, of: (old: Figure) => boolean): number => {
    const mine = wordsOf(now);
    return Math.max(0, ...known.filter((old) => old.kind === now.kind && of(old)).map((old) => [...wordsOf(old)].filter((word) => mine.has(word)).length));
  };
  const now = figuresIn(after);
  return now.flatMap((one) => {
    if (!changed.has(one.block.id) || !known.some(({ key }) => key === one.key)) return [];
    // Two figures in one breath share their words: which is beside which is not known.
    const beside = now.filter((other) => other.block === one.block && other !== one && other.near === one.near).map(({ key }) => key);
    const theirs = shared(one, ({ key }) => key !== one.key && !beside.includes(key));
    return theirs > shared(one, ({ key }) => key === one.key) ? [one.raw] : [];
  });
}
