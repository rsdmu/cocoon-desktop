import { useState, type RefObject } from "react";
import type { Option } from "./choices.js";
import { caretRect, findTrigger, followTrigger, type Trigger } from "./trigger.js";

interface Opened {
  trigger: Trigger;
  anchor: DOMRect;
}

/**
 * The list under the caret: when it opens, what is searched, and the option the keyboard is on.
 * Escape closes it for that sign; it opens again at the next one.
 */
export function useSuggest(field: RefObject<HTMLTextAreaElement | null>) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [refused, setRefused] = useState<number | null>(null);
  const [wanted, setWanted] = useState<string | null>(null);

  const open = (trigger: Trigger) => {
    if (!field.current) return;
    setWanted(null);
    setRefused(null);
    setOpened({ trigger, anchor: caretRect(field.current, trigger.start) });
  };

  /** After each change of the words or of the caret. Only writing opens it, a moved caret never does. */
  const follow = (text: string, caret: number, wrote: boolean) => {
    if (opened) {
      const next = followTrigger(opened.trigger, text, caret);
      if (next) {
        if (next.query !== opened.trigger.query) {
          setWanted(null);
          setOpened({ ...opened, trigger: next });
        }
        return;
      }
      setOpened(null);
    }
    const found = findTrigger(text, caret);
    // The sign was taken away: written again in the same place, it is another one.
    if (!found) setRefused(null);
    else if (wrote && found.start !== refused) open(found);
  };

  const close = (refuse = false) => {
    if (refuse && opened) setRefused(opened.trigger.start);
    setOpened(null);
  };

  return { trigger: opened?.trigger ?? null, anchor: opened?.anchor ?? null, wanted, setWanted, open, follow, close };
}

/** The option after an arrow, round the ends. */
export function step(options: Option[], active: string | null, by: 1 | -1): string | null {
  if (!options.length) return null;
  const at = options.findIndex(({ id }) => id === active);
  return options[(at + by + options.length) % options.length].id;
}
