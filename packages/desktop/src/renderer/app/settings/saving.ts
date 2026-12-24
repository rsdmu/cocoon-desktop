import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Settings } from "@cocoon/shared";
import { actions, client, useLocale } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { toast } from "@cocoon/kit";

export type SaveState = "idle" | "saving" | "saved" | "failed";

export interface Saver {
  state: SaveState;
  save: (values: Partial<Settings>) => Promise<boolean>;
  retry: () => void;
}

/** Each change is saved at once; the word « Saved » stays a moment beside the title. */
export function useSaver(): Saver {
  const [state, setState] = useState<SaveState>("idle");
  const last = useRef<Partial<Settings>>({});
  const turn = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const save = useCallback(async (values: Partial<Settings>) => {
    const mine = ++turn.current;
    last.current = values;
    clearTimeout(timer.current);
    setState("saving");
    try {
      await actions.patchSettings(values);
      if (mine === turn.current) {
        setState("saved");
        timer.current = setTimeout(() => setState("idle"), 2400);
      }
      return true;
    } catch {
      // The store has already said why, in a toast.
      if (mine === turn.current) setState("failed");
      return false;
    }
  }, []);

  return useMemo(() => ({ state, save, retry: () => void save(last.current) }), [state, save]);
}

/** Calls the gateway for what the store has no action for; a failure is told in a toast. */
export function useAttempt(): <R>(act: () => Promise<R>) => Promise<R | undefined> {
  const locale = useLocale();
  const t = useT(settingsWords);
  return useCallback(
    async (act) => {
      try {
        return await act();
      } catch (error) {
        toast({ text: error instanceof ClientError ? error.words[locale] : t("failedLine"), tone: "danger" });
        return undefined;
      }
    },
    [locale, t],
  );
}

const RESETS: Array<keyof Settings> = ["locale", "theme", "textSize", "chatSide", "chatWidth", "tone", "terminology", "shortcuts"];

/** Puts the first values back, and offers the present ones again. */
export function useReset(settings: Settings): () => Promise<void> {
  const attempt = useAttempt();
  const t = useT(settingsWords);
  return async () => {
    const before = Object.fromEntries(RESETS.map((key) => [key, settings[key]])) as Partial<Settings>;
    const after = await attempt(() => client().resetSettings(RESETS));
    if (!after) return;
    toast({
      text: t("resetDone"),
      tone: "success",
      act: { label: t("undo"), onPress: () => void actions.patchSettings(before).catch(() => undefined) },
    });
  };
}

/** A text being typed: kept here, saved after a pause, on leaving the field and on leaving the page. */
export function useDraft(value: string, commit: (value: string) => void): { value: string; set: (value: string) => void; flush: () => void } {
  const [draft, setDraft] = useState(value);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(commit);
  latest.current = commit;

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (pending.current === null) return;
    const text = pending.current;
    pending.current = null;
    latest.current(text);
  }, []);

  useEffect(() => {
    if (pending.current === null) setDraft(value);
  }, [value]);
  useEffect(() => flush, [flush]);

  const set = (text: string) => {
    setDraft(text);
    pending.current = text;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  };
  return { value: draft, set, flush };
}
