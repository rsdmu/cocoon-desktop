import { useCallback, useState } from "react";
import type { Bilingual, LocaleCode, Plugin } from "@cocoon/shared";
import { ClientError } from "../../client/types.js";
import { client, useLocale } from "../../client/store.js";
import { pluginWords } from "../../i18n/plugins.js";
import { toast } from "@cocoon/kit";
import { missingSettings } from "./facts.js";

/** What went wrong, in the gateway's own words when it gave some. */
export function wordsOf(error: unknown, locale: LocaleCode): string {
  const words: Bilingual | undefined = error instanceof ClientError ? error.words : undefined;
  return words?.[locale] || pluginWords[locale].failed_act;
}

export interface PluginActs {
  /** The act on its way: `<plugin id>:<what>`. */
  busy: string | null;
  turn(plugin: Plugin, on: boolean): Promise<boolean>;
  allow(plugin: Plugin): Promise<boolean>;
  restart(plugin: Plugin): Promise<boolean>;
  setTool(plugin: Plugin, tool: string, allowed: boolean): Promise<boolean>;
  saveSettings(plugin: Plugin, values: Record<string, string | boolean>): Promise<boolean>;
  remove(plugin: Plugin): Promise<boolean>;
}

/** The new state of a plugin comes back as an event; here only the wait and the refusal are kept. */
export function usePluginActs(): PluginActs {
  const locale = useLocale();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async (name: string, act: () => Promise<unknown>): Promise<boolean> => {
      setBusy(name);
      try {
        await act();
        return true;
      } catch (error) {
        toast({ text: wordsOf(error, locale), tone: "danger" });
        return false;
      } finally {
        setBusy((now) => (now === name ? null : now));
      }
    },
    [locale],
  );
  return {
    busy,
    turn: (plugin, on) => run(`${plugin.id}:turn`, () => client().patchPlugin(plugin.id, { enabled: on })),
    allow: (plugin) =>
      run(`${plugin.id}:allow`, async () => {
        const allowed = await client().acceptPlugin(plugin.id);
        // What lacks a setting is allowed and stays off: its page asks for the setting.
        if (!allowed.enabled && !missingSettings(allowed).length) await client().patchPlugin(plugin.id, { enabled: true });
      }),
    restart: (plugin) => run(`${plugin.id}:restart`, () => client().patchPlugin(plugin.id, { enabled: true })),
    setTool: (plugin, tool, allowed) =>
      run(`${plugin.id}:tool:${tool}`, () => client().patchPlugin(plugin.id, { tools: { [tool]: allowed } })),
    saveSettings: (plugin, values) =>
      run(`${plugin.id}:settings`, () => client().patchPlugin(plugin.id, { settings: values })),
    remove: (plugin) => run(`${plugin.id}:remove`, () => client().removePlugin(plugin.id)),
  };
}
