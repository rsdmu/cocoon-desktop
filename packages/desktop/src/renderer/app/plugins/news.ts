import { useEffect, useRef, useState } from "react";
import type { Plugin } from "@cocoon/shared";
import { useSay, useT } from "../../i18n/index.js";
import { pluginWords } from "../../i18n/plugins.js";
import { stateOf, type StateKey } from "./facts.js";

/** What changed by itself, in one sentence for a screen reader: « Letters: on ». */
export function useNews(plugins: Plugin[]): string {
  const t = useT(pluginWords);
  const say = useSay();
  const before = useRef<Map<string, { state: StateKey; name: string }> | null>(null);
  const [told, setTold] = useState("");
  useEffect(() => {
    const now = new Map(plugins.map((one) => [one.id, { state: stateOf(one), name: say(one.manifest.name) }]));
    const old = before.current;
    before.current = now;
    if (!old) return;
    const news = [
      ...[...now].filter(([id, one]) => old.get(id)?.state !== one.state).map(([, one]) => t("said", { name: one.name, state: t(`state_${one.state}`) })),
      ...[...old].filter(([id]) => !now.has(id)).map(([, one]) => t("said_removed", { name: one.name })),
    ];
    if (news.length) setTold(news.join(". "));
  }, [plugins]); // eslint-disable-line react-hooks/exhaustive-deps
  return told;
}
