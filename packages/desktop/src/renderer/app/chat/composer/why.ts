import { LEAST_GB, MOST_ATTACHMENTS } from "@cocoon/shared";
import type { ComposerWord } from "../../../i18n/composer.js";
import type { Draft } from "./drafts.js";
import type { Around } from "./useAround.js";

export const LIMIT = 8000;
/** The last characters before the limit are counted. */
const NEAR = 500;
export const isCounted = (length: number): boolean => LIMIT - length <= NEAR;

export interface Why {
  key: ComposerWord;
  n?: number;
  /** Said as soon as there are words; the others only when one tries to send. */
  early?: boolean;
}

/** Why the message cannot leave now; null when it can. The field stays usable in every case. */
export function whyNot(draft: Draft, { linked, modelReady, weak, otherChip, answer, command }: Pick<Around, "linked" | "modelReady" | "weak" | "otherChip" | "answer" | "command">): Why | null {
  const { text, items } = draft;
  const empty = !text.trim() && !command;
  if (!linked) return { key: "whyLink", early: !empty };
  if (!modelReady && weak) return { key: otherChip ? "whyChip" : "whyWeak", n: LEAST_GB, early: !empty };
  if (!modelReady) return { key: "whyModel", early: !empty };
  if (text.length > LIMIT) return { key: "whyLong", n: text.length - LIMIT, early: true };
  if (items.length > MOST_ATTACHMENTS) return { key: "whyMany", n: items.length - MOST_ATTACHMENTS, early: true };
  if (items.some((item) => item.part !== undefined)) return { key: "whyUploading" };
  if (items.some((item) => item.error)) return { key: "whyFailed" };
  if (answer) return { key: "whyRunning" };
  return empty ? { key: "whyEmpty" } : null;
}
