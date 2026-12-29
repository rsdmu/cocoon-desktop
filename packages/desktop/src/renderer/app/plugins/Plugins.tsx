import { useMemo, useState } from "react";
import type { Plugin } from "@cocoon/shared";
import { useLocale, useMe, usePlugins, useStore } from "../../client/store.js";
import { useSay, useT } from "../../i18n/index.js";
import { pluginWords } from "../../i18n/plugins.js";
import { Button, Skeleton, State, Status } from "@cocoon/kit";
import { Shelf, type Extension } from "../extensions/Shelf.js";
import { usePluginActs } from "./acts.js";
import { AddPlugin } from "./AddPlugin.js";
import { Detail } from "./Detail.js";
import { useNews } from "./news.js";
import { Review } from "./Review.js";
import { openPlugin, usePluginPage } from "./usePluginPage.js";
import "./Plugins.css";
import { PlaceAlone } from "../shell/Place.js";

/** The page of the plugins. A phone reads the work; what runs on the computer is decided there. */
export function PluginsPage({ id }: { id?: string }) {
  const t = useT(pluginWords);
  const known = useStore((s) => s.app !== null);
  const me = useMe();
  if (!known) return <PlaceAlone><Skeleton shape="row" lines={4} label={t("wait")} /></PlaceAlone>;
  if (me?.kind === "phone") return <State kind="empty" scene="plug" title={t("barred_title")} />;
  return <PluginShelf id={id} />;
}

const sources = ["installed", "bundled"] as const;

function PluginShelf({ id }: { id?: string }) {
  const t = useT(pluginWords);
  const say = useSay();
  const locale = useLocale();
  const plugins = usePlugins();
  const acts = usePluginActs();
  const [adding, setAdding] = useState(false);
  /** Kept whole: a plugin just added may come here before its event does. */
  const [reviewing, setReviewing] = useState<Plugin | null>(null);
  const does = usePluginPage(acts, setReviewing);
  const told = useNews(plugins);

  const shown = plugins.find((one) => one.id === id);
  const live = reviewing && (plugins.find((one) => one.id === reviewing.id) ?? reviewing);
  const groups = useMemo(() => {
    const asExtension = (plugin: Plugin): Extension => ({
      id: plugin.id,
      name: say(plugin.manifest.name),
      line: say(plugin.manifest.description),
      on: plugin.enabled,
      busy: plugin.state === "starting",
      need: plugin.state === "review" ? <Button onPress={() => setReviewing(plugin)}>{t("review")}<span className="ex-heard"> {say(plugin.manifest.name)}</span></Button> : undefined,
      note: plugin.state === "failed" ? <Status tone="danger" label={t("state_failed")} /> : undefined,
      also: [plugin.manifest.author, ...(plugin.manifest.commands ?? []).map((one) => say(one.title)), ...plugin.tools.map((one) => one.name)].join(" "),
    });
    return sources.map((source) => ({
      name: t(source),
      items: plugins.filter((one) => one.source === source).map(asExtension).sort((a, b) => a.name.localeCompare(b.name, locale)),
    }));
    // `say` and `t` follow the locale.
  }, [plugins, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Shelf
      title={t("title")}
      kind="plugin"
      act={<Button onPress={() => setAdding(true)} data-testid="plugin-add-open">{t("add")}</Button>}
      groups={groups}
      chosen={id}
      onOpen={(one) => openPlugin(one === id ? undefined : one)}
      onTurn={(one, on) => void does.turn(plugins.find((plugin) => plugin.id === one)!, on)}
    >
      {id && !shown ? <p className="ex-quiet" role="status">{t("gone_title")}</p> : null}
      <p className="ex-heard" role="status">{told}</p>
      {shown ? (
        <Detail
          key={shown.id}
          plugin={shown}
          acts={acts}
          onClose={() => openPlugin()}
          onReview={setReviewing}
          onTry={(command) => void does.tryIt(shown, command)}
          onRemove={(plugin) => void does.remove(plugin)}
        />
      ) : null}
      {adding ? (
        <AddPlugin
          onClose={() => setAdding(false)}
          onAdded={(plugin) => {
            setAdding(false);
            openPlugin(plugin.id);
            setReviewing(plugin);
          }}
        />
      ) : null}
      <Review plugin={live} busy={live !== null && acts.busy === `${live.id}:allow`} onAllow={(plugin) => void does.allow(plugin)} onClose={() => setReviewing(null)} />
    </Shelf>
  );
}
