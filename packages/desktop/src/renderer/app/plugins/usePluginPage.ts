import type { Plugin, PluginCommand } from "@cocoon/shared";
import { client, useLocale } from "../../client/store.js";
import { useSay, useT } from "../../i18n/index.js";
import { pluginWords } from "../../i18n/plugins.js";
import { toast } from "@cocoon/kit";
import { go, tell } from "../areas.js";
import { wordsOf, type PluginActs } from "./acts.js";
import { draftFor, missingSettings } from "./facts.js";

export const openPlugin = (id?: string) => go({ page: "plugins", id });

/** What each act leads to: a review first, a setting to fill in, the plugin itself, a conversation. */
export function usePluginPage(acts: PluginActs, setReviewing: (plugin: Plugin | null) => void) {
  const t = useT(pluginWords);
  const say = useSay();
  const locale = useLocale();

  async function turn(plugin: Plugin, on: boolean) {
    if (on && plugin.state === "review") return setReviewing(plugin);
    const missing = on ? missingSettings(plugin)[0] : undefined;
    if (missing) {
      toast({ text: t("missing", { label: say(missing.label) }), tone: "warning" });
      return openPlugin(plugin.id);
    }
    await acts.turn(plugin, on);
  }

  async function allow(plugin: Plugin) {
    if (!(await acts.allow(plugin))) return;
    setReviewing(null);
    openPlugin(plugin.id);
  }

  async function remove(plugin: Plugin) {
    if (await acts.remove(plugin)) openPlugin();
  }

  async function tryIt(plugin: Plugin, command: PluginCommand) {
    try {
      const session = await client().createSession();
      const kind = draftFor(command);
      if (kind) await client().openDoc(session.id, { kind });
      go({ page: "session", sessionId: session.id });
      tell("compose", { text: `/${command.id}`, focus: true, command: { pluginId: plugin.id, commandId: command.id } });
    } catch (error) {
      toast({ text: wordsOf(error, locale), tone: "danger" });
    }
  }

  return { turn, allow, remove, tryIt };
}
