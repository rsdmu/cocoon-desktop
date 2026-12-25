import type { Attachment, Bilingual, Connector, ConnectorId, DocKind, DocSummary, FileGrant, Plugin } from "@cocoon/shared";
import type { IconName, T } from "@cocoon/kit";
import type { ComposerWord } from "../../../i18n/composer.js";
import { baseName } from "./files.js";
import { matches, webAddress } from "./trigger.js";

/** What choosing a line of the list does. */
export type Act =
  | { do: "attach"; attachment: Attachment }
  | { do: "pick"; kind: "file" | "folder" }
  | { do: "search"; connectorId: ConnectorId }
  | { do: "connect"; connectorId: ConnectorId }
  | { do: "command"; pluginId: string; commandId: string }
  | { do: "plugins" };

export interface Option {
  id: string;
  label: string;
  line?: string;
  icon: IconName;
  /** At the right: « Turn on ». */
  hint?: string;
  act: Act;
}

export interface Group {
  id: string;
  label: string;
  options: Option[];
}

const DOC_ICON: Record<DocKind, IconName> = { text: "text-doc", sheet: "sheet", slides: "slides", email: "email", source: "scan" };
const CONNECTOR_ICON: Record<ConnectorId, IconName> = { google_workspace: "link", microsoft_365: "link", browser: "globe" };
const RECENT = 6;

export function iconOf(attachment: Attachment | undefined): IconName {
  if (attachment?.kind === "folder") return "folder";
  if (attachment?.kind === "doc") return "text-doc";
  if (attachment?.kind === "connector") return CONNECTOR_ICON[attachment.connectorId];
  return "file";
}

interface MentionInput {
  query: string;
  docs: DocSummary[];
  grants: FileGrant[];
  connectors: Connector[];
  canPick: boolean;
  t: T<ComposerWord>;
}

/** The folder a file stands in, the last two names of it: enough to tell two reports apart. */
const placeOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).slice(-3, -1).join(" / ");

function connectorOption(connector: Connector, t: MentionInput["t"]): Option {
  const { id, name, state, account } = connector;
  if (state === "on") {
    return {
      id: `connector-${id}`, label: name, line: account ?? t(id === "browser" ? "webPage" : "searchIn"),
      icon: CONNECTOR_ICON[id], act: { do: "search", connectorId: id },
    };
  }
  const hint = state === "expired" ? "signInAgain" : state === "signing_in" ? "signingIn" : "turnOn";
  return { id: `connector-${id}`, label: name, icon: CONNECTOR_ICON[id], hint: t(hint), act: { do: "connect", connectorId: id } };
}

export function mentionGroups({ query, docs, grants, connectors, canPick, t }: MentionInput): Group[] {
  const groups: Group[] = [];
  const address = webAddress(query);
  if (address && connectors.some(({ id, state }) => id === "browser" && state === "on")) {
    const attachment: Attachment = { kind: "connector", connectorId: "browser", name: address.host, query: address.href };
    groups.push({ id: "web", label: t("groupWeb"), options: [{ id: "web-address", label: t("readPage", { address: address.host + (address.pathname === "/" ? "" : address.pathname) }), icon: "globe", act: { do: "attach", attachment } }] });
  }
  groups.push({
    id: "docs",
    label: t("groupDocs"),
    options: docs.filter(({ title }) => matches(title, query)).map((doc) => ({
      id: `doc-${doc.id}`, label: doc.title, icon: DOC_ICON[doc.kind], act: { do: "attach", attachment: { kind: "doc", docId: doc.id, name: doc.title } },
    })),
  });
  const files: Option[] = [...grants]
    .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt))
    .filter(({ path }) => matches(baseName(path), query))
    .slice(0, RECENT)
    .map(({ id, path, kind }) => {
      const name = baseName(path);
      const folder = kind === "directory";
      return { id: `grant-${id}`, label: name, line: placeOf(path), icon: folder ? "folder" : "file", act: { do: "attach", attachment: { kind: folder ? "folder" : "file", path, name } } };
    });
  if (canPick && matches(t("chooseFile"), query)) files.push({ id: "pick-file", label: t("chooseFile"), icon: "attach", act: { do: "pick", kind: "file" } });
  if (canPick && matches(t("chooseFolder"), query)) files.push({ id: "pick-folder", label: t("chooseFolder"), icon: "folder", act: { do: "pick", kind: "folder" } });
  groups.push({ id: "files", label: t("groupFiles"), options: files });
  groups.push({
    id: "accounts",
    label: t("groupAccounts"),
    options: connectors.filter(({ name }) => matches(name, query)).map((connector) => connectorOption(connector, t)),
  });
  return groups.filter(({ options }) => options.length);
}

interface CommandInput {
  query: string;
  plugins: Plugin[];
  /** The kind of the work on the left; « none » when there is no work. */
  kind: DocKind | "none";
  /** The page of plugins can be opened from here. */
  pages: boolean;
  say: (both: Bilingual) => string;
  t: T<ComposerWord>;
}

export function commandGroups({ query, plugins, kind, pages, say, t }: CommandInput): Group[] {
  const groups: Group[] = plugins
    .filter((plugin) => plugin.enabled && plugin.state === "ready")
    .map((plugin) => ({
      id: plugin.id,
      label: say(plugin.manifest.name),
      options: (plugin.manifest.commands ?? [])
        .filter(({ appliesTo }) => appliesTo.includes(kind))
        .filter(({ title, id }) => matches(`${say(title)} ${id} ${say(plugin.manifest.name)}`, query))
        .map((command): Option => ({
          id: `command-${plugin.id}-${command.id}`, label: say(command.title), line: say(command.description), icon: "slash",
          act: { do: "command", pluginId: plugin.id, commandId: command.id },
        })),
    }))
    .filter(({ options }) => options.length);
  if (!pages) return groups;
  return [...groups, { id: "manage", label: "", options: [{ id: "manage-plugins", label: t("managePlugins"), icon: "puzzle", act: { do: "plugins" } }] }];
}

/** The start and the end of what is selected: enough to know it. */
export function excerpt(text: string, most = 44): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= most ? line : `${line.slice(0, most - 1).trimEnd()}…`;
}
