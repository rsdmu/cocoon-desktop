/** One thing the person said once, in their own words. */
export interface MemoryLine {
  id: string;
  text: string;
  createdAt: string;
  /** Where it was said. The conversation may be deleted since: its title stays. */
  session?: { id: string; title: string };
  /** A later line says otherwise: this one is not used any more. */
  replacedAt?: string;
  /** Kept by the daily review, and not asked for. */
  byItself?: true;
  /** Not shown to the person yet: until then it serves in no text and no answer. */
  isNew?: true;
}

/** What the last daily review changed, for the page of the memory. `full`: Cocoon keeps nothing more by itself. */
export interface MemoryReview {
  id: string;
  at: string;
  added: number;
  replaced: number;
  merged: number;
  full: boolean;
}

/** What an answer tells of the memory. */
export interface MemoryTold {
  /** The person asked to keep this: in the memory, or in its place of the settings (the signature, a word to use). `text`: only what is kept, in the person's words. */
  remembered?: { id: string; text: string; where: "memory" | "writing"; undone?: true };
  /** The person asked to forget this line: it is deleted. It stands here whole, so that « Undo » gives it back; the same route takes back either act. */
  forgotten?: MemoryLine & { undone?: true };
  /** Said again by the person: it can be kept. `text` is the question, in their language. */
  offer?: { id: string; text: string; answer?: "yes" | "no" };
  /** Facts of the memory whose figure or name stands in the answer. Not the lines on how to write. */
  used?: Array<Pick<MemoryLine, "id" | "text" | "createdAt">>;
}
