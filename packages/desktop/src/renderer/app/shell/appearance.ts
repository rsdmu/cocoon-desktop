import { useEffect, useSyncExternalStore } from "react";
import type { Settings } from "@cocoon/shared";

const DARK = "(prefers-color-scheme: dark)";

function useSystemDark(): boolean {
  return useSyncExternalStore(
    (act) => {
      const query = window.matchMedia(DARK);
      query.addEventListener("change", act);
      return () => query.removeEventListener("change", act);
    },
    () => window.matchMedia(DARK).matches,
  );
}

const SIZES = ["ct-text-large", "ct-text-larger"] as const;

/** Language, theme and size of text, on <html>, where the tokens and the readers look for them. */
export function useAppearance(settings: Pick<Settings, "locale" | "theme" | "textSize">): void {
  const systemDark = useSystemDark();
  const dark = settings.theme === "dark" || (settings.theme === "system" && systemDark);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.classList.toggle("light", !dark);
  }, [dark]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove(...SIZES);
    if (settings.textSize !== "normal") root.classList.add(`ct-text-${settings.textSize}`);
  }, [settings.textSize]);

  useEffect(() => {
    document.documentElement.lang = settings.locale;
  }, [settings.locale]);
}
