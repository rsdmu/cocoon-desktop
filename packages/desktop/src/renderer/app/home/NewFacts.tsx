import { useEffect, useRef, useState } from "react";
import type { MemoryLine, MemoryReview } from "@cocoon/shared";
import { Button, Notice } from "@cocoon/kit";
import { toastError } from "../../client/say.js";
import { client, useLocale } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { plural, useT } from "../../i18n/index.js";
import { go } from "../areas.js";

const MOST_SHOWN = 5;

interface Found { lines: MemoryLine[]; review: MemoryReview | null }

/**
 * What the daily review kept and nobody has seen. Somebody else may see the screen: the lines themselves
 * are not in the page before « Show ». Those that are shown are told as seen then.
 */
export function NewFacts() {
  const t = useT(homeWords);
  const locale = useLocale();
  const [found, setFound] = useState<Found | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const place = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let here = true;
    Promise.all([client().memory(), client().memoryReview()]).then(
      ([all, review]) => here && setFound({ lines: all.filter((line) => line.isNew && !line.replacedAt), review }),
      // Nothing to tell, and no error: the page of the memory says what it could not read.
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, []);
  // « Show » is gone: the focus goes to what it opened, not to « Undo » where a second press would take it all back.
  useEffect(() => {
    if (open) place.current?.focus();
  }, [open]);

  if (!found?.lines.length) return null;
  const { lines, review } = found;
  const shown = lines.slice(0, MOST_SHOWN);
  const show = () => {
    setOpen(true);
    void client().seenMemory(shown.map((line) => line.id)).catch(() => undefined);
  };
  const undo = async (id: string) => {
    setBusy(true);
    try {
      const after = new Set((await client().undoMemoryReview(id)).map((line) => line.id));
      // One press takes back one review: what an earlier day brought is still there, and still said.
      const rest = lines.filter((line) => after.has(line.id));
      const before = rest.length ? await client().memoryReview().catch(() => null) : null;
      if (!rest.length) place.current?.parentElement?.querySelector<HTMLElement>("textarea")?.focus();
      setFound({ lines: rest, review: before });
    } catch (error) {
      toastError(error);
    }
    setBusy(false);
  };
  const title = open ? t("newFactsTitle") : plural(locale, lines.length, t("newFactsOne"), t("newFacts"));

  return (
    <div ref={place} className="hm-new" role="group" aria-label={title} tabIndex={-1}>
      <Notice
        title={title}
        acts={open ? (
          <>
            {review ? <Button busy={busy} onPress={() => void undo(review.id)}>{t("newFactsUndo")}</Button> : null}
            <Button onPress={() => go({ page: "settings", section: "memory" })}>{t("newFactsAll")}</Button>
          </>
        ) : <Button onPress={show}>{t("newFactsShow")}</Button>}
      >
        {open ? (
          <>
            <ul>
              {shown.map((line) => <li key={line.id}>{line.text}</li>)}
              {lines.length > shown.length ? <li className="hm-new-more">{t("newFactsMore", { n: lines.length - shown.length })}</li> : null}
            </ul>
            {t("newFactsDaily")}
          </>
        ) : t("newFactsLine")}
      </Notice>
    </div>
  );
}
