import type { Plugin, PluginCommand } from "@cocoon/shared";
import { useSay, useT } from "../../i18n/index.js";
import { pluginWords } from "../../i18n/plugins.js";
import { Button, Notice, Panel, Row, List } from "@cocoon/kit";
import { Abilities, More } from "../extensions/May.js";
import type { PluginActs } from "./acts.js";
import { Declares, Exactly } from "./Declares.js";
import { draftFor, webPage } from "./facts.js";
import { SettingsForm } from "./SettingsForm.js";

interface DetailProps {
  plugin: Plugin;
  acts: PluginActs;
  onClose: () => void;
  onReview: (plugin: Plugin) => void;
  onTry: (command: PluginCommand) => void;
  onRemove: (plugin: Plugin) => void;
}

/** One plugin at the right: what one can do with it first, then what it needs and may do. Its switch is on its row. */
export function Detail({ plugin, acts, onClose, onReview, onTry, onRemove }: DetailProps) {
  const t = useT(pluginWords);
  const say = useSay();
  const { manifest } = plugin;
  const page = webPage(manifest.homepage);
  return (
    <Panel open onClose={onClose} title={say(manifest.name)}>
      <div className="ex-stack" data-testid="plugin-detail">
        <Standing plugin={plugin} acts={acts} onReview={onReview} />
        <p>{say(manifest.description)}</p>
        <Commands plugin={plugin} onTry={onTry} />
        {manifest.settings?.length ? (
          <SettingsForm plugin={plugin} busy={acts.busy === `${plugin.id}:settings`} onSave={(values) => acts.saveSettings(plugin, values)} />
        ) : null}
        <Abilities
          items={plugin.state === "review" ? [] : plugin.tools.map((tool) => ({
            id: tool.name, label: tool.name, hint: tool.description, on: tool.allowed, access: tool.readOnly ? "read" : "write", busy: acts.busy === `${plugin.id}:tool:${tool.name}`,
          }))}
          onTurn={(name, allowed) => void acts.setTool(plugin, name, allowed)}
        />
        <More>
          <Declares manifest={manifest} />
          <Exactly plugin={plugin} />
          {page ? <a className="pg-link" href={page.href} target="_blank" rel="noopener noreferrer">{page.host}</a> : null}
          {plugin.source === "installed" ? (
            <div>
              <Button kind="danger" busy={acts.busy === `${plugin.id}:remove`} hold={{ how: t("remove_hold"), again: t("remove_again") }} onPress={() => onRemove(plugin)}>{t("remove")}</Button>
            </div>
          ) : null}
        </More>
      </div>
    </Panel>
  );
}

/** What stands in the way, with the next act. */
function Standing({ plugin, acts, onReview }: Pick<DetailProps, "plugin" | "acts" | "onReview">) {
  const t = useT(pluginWords);
  const say = useSay();
  if (plugin.state === "review") {
    return <Notice tone="warning" title={t(plugin.previous ? "changed_line" : "review_line")} acts={<Button onPress={() => onReview(plugin)}>{t("review")}</Button>} />;
  }
  if (plugin.state !== "failed") return null;
  return (
    <Notice
      tone="danger"
      title={t("state_failed")}
      acts={<Button icon="retry" busy={acts.busy === `${plugin.id}:restart`} onPress={() => void acts.restart(plugin)}>{t("restart")}</Button>}
    >
      {plugin.error ? <pre className="pg-words" tabIndex={0}>{say(plugin.error)}</pre> : null}
    </Notice>
  );
}

/** Once it is on, a command that needs no source at hand is tried from here. */
function Commands({ plugin, onTry }: Pick<DetailProps, "plugin" | "onTry">) {
  const t = useT(pluginWords);
  const say = useSay();
  const commands = plugin.manifest.commands ?? [];
  if (!commands.length) return null;
  const ready = plugin.enabled && plugin.state === "ready";
  return (
    <List label={t("commands")} lined className="pg-commands">
      {commands.map((command) => (
        <Row
          key={command.id}
          title={say(command.title)}
          line={say(command.description)}
          end={ready && draftFor(command) !== undefined ? <Button onPress={() => onTry(command)} data-testid={`plugin-try-${command.id}`}>{t("try")}</Button> : undefined}
        />
      ))}
    </List>
  );
}
