import type { Bilingual, Plugin, PluginManifest } from "@cocoon/shared";
import { plural, useSay, useT } from "../../i18n/index.js";
import { useLocale } from "../../client/store.js";
import { pluginWords } from "../../i18n/plugins.js";
import { Facts, Hosts, type Fact } from "../extensions/May.js";
import { runsProgram, serversOf, type Fresh } from "./facts.js";

/** What a plugin declares, one line a thing. `only`: what is new since it was allowed. */
export function Declares({ manifest, only }: { manifest: PluginManifest; only?: Fresh }) {
  const t = useT(pluginWords);
  const say = useSay();
  const locale = useLocale();
  const { files, network, externalActions } = manifest.permissions;
  const programs = serversOf(manifest).length;
  const hosts = only ? only.hosts : network;
  const items: Fact[] = [];
  if (only ? only.programs : programs > 0) items.push({ id: "runs", mark: "beware", text: plural(locale, programs, t("runs_one"), t("runs_many")) });
  if (only?.author) items.push({ id: "author", mark: "beware", text: t("fresh_author", { author: manifest.author }) });
  if (only ? only.files : files !== "none") items.push({ id: "files", mark: files === "none" ? "never" : "does", text: t(`files_${files}`) });
  if (hosts.length) items.push({ id: "hosts", mark: "does", text: <Hosts hosts={hosts} /> });
  for (const action of only ? only.actions : externalActions) items.push({ id: action.en, mark: "asks", text: t("after_yes", { what: say(action) }) });
  if (only?.commands.length) items.push({ id: "commands", mark: "does", text: t("fresh_commands", { names: (manifest.commands ?? []).filter((one) => only.commands.includes(one.id)).map((one) => say(one.title)).join(", ") }) });
  if (only?.guidance) items.push({ id: "guidance", mark: "does", text: t("fresh_guidance") });
  if (!only && !runsProgram(manifest) && files === "none" && !hosts.length && !externalActions.length) items.push({ id: "nothing", mark: "never", text: t("runs_none") });
  if (only?.nothing) items.push({ id: "same", mark: "does", text: t("fresh_nothing") });
  return <Facts items={items} />;
}

/** The exact words: the command that is run, what is added to each request, the tools it told. */
export function Exactly({ plugin }: { plugin: Plugin }) {
  const { manifest, tools } = plugin;
  return (
    <>
      {serversOf(manifest).map((server) => <pre key={server.id} className="pg-words" tabIndex={0} aria-label={server.id}>{[...server.env, server.line].join("\n")}</pre>)}
      {manifest.guidance ? <Guidance text={manifest.guidance} /> : null}
      {tools.length ? <p className="ex-quiet">{tools.map((tool) => tool.name).join(", ")}</p> : null}
      <Caption manifest={manifest} />
    </>
  );
}

export function Guidance({ text }: { text: Bilingual }) {
  const t = useT(pluginWords);
  const say = useSay();
  return (
    <section className="ex-part">
      <h3>{t("guidance")}</h3>
      <blockquote className="pg-guidance">{say(text)}</blockquote>
    </section>
  );
}

function Caption({ manifest }: { manifest: PluginManifest }) {
  const t = useT(pluginWords);
  return <p className="ex-quiet">{t("version", { version: manifest.version })} · {manifest.author} · {manifest.license}</p>;
}
