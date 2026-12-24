import type { Bilingual, DocKind, Plugin, PluginCommand, PluginManifest } from "@cocoon/shared";

/** What a plugin says about itself, read without drawing anything. */

export function serversOf(manifest: PluginManifest): Array<{ id: string; line: string; env: string[] }> {
  return Object.entries(manifest.mcpServers ?? {}).map(([id, server]) => ({
    id,
    line: [server.command, ...(server.args ?? [])].map(quoted).join(" "),
    env: Object.entries(server.env ?? {}).map(([key, value]) => `${key}=${value}`),
  }));
}

/** Where one argument ends and the next begins must stay visible. */
function quoted(part: string): string {
  return part === "" || /[\s"']/.test(part) ? JSON.stringify(part) : part;
}

export function runsProgram(manifest: PluginManifest): boolean {
  return Object.keys(manifest.mcpServers ?? {}).length > 0;
}

export type StateKey = "on" | "off" | "review" | "changed" | "starting" | "failed";

export function stateOf(plugin: Plugin): StateKey {
  if (plugin.state === "review") return plugin.previous ? "changed" : "review";
  if (plugin.state === "starting" || plugin.state === "failed") return plugin.state;
  return plugin.enabled && plugin.state === "ready" ? "on" : "off";
}

/** The settings that must be filled in and are not. A switch always has a value. */
export function missingSettings(plugin: Plugin): Array<{ key: string; label: Bilingual }> {
  return (plugin.manifest.settings ?? []).filter(
    (one) => one.required && one.type !== "toggle" && !plugin.settingsValues[one.key] && !one.default,
  );
}

/** One part of what a plugin asks for, and what of it the person has not accepted yet. */
export interface Fresh {
  programs: boolean;
  hosts: string[];
  /** The access to files is not the one accepted before. */
  files: boolean;
  actions: Bilingual[];
  commands: string[];
  guidance: boolean;
  author: boolean;
  /** Something is gone or only its words changed: nothing more is asked. */
  nothing: boolean;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function freshSince(previous: PluginManifest, now: PluginManifest): Fresh {
  const hosts = now.permissions.network.filter((host) => !previous.permissions.network.includes(host));
  const actions = now.permissions.externalActions.filter(
    (action) => !previous.permissions.externalActions.some((old) => same(old, action)),
  );
  const old = previous.commands ?? [];
  const commands = (now.commands ?? [])
    .filter((command) => !same(old.find((one) => one.id === command.id), command))
    .map((command) => command.id);
  const found = {
    programs: runsProgram(now) && !same(serversOf(previous), serversOf(now)),
    hosts,
    files: previous.permissions.files !== now.permissions.files,
    actions,
    commands,
    guidance: Boolean(now.guidance) && !same(previous.guidance, now.guidance),
    author: previous.author !== now.author,
  };
  const nothing =
    !found.programs && !found.files && !found.guidance && !found.author &&
    !hosts.length && !actions.length && !commands.length;
  return { ...found, nothing };
}

/** Only a web page is opened, never another kind of address. */
export function webPage(address: string | undefined): { href: string; host: string } | null {
  if (!address) return null;
  try {
    const url = new URL(address);
    return url.protocol === "https:" || url.protocol === "http:" ? { href: url.href, host: url.host } : null;
  } catch {
    return null;
  }
}

/** The empty work a command needs beside it: null for none, undefined when only a source does. */
export function draftFor(command: PluginCommand): Exclude<DocKind, "source"> | null | undefined {
  if (command.appliesTo.includes("none")) return null;
  return command.appliesTo.find((kind): kind is Exclude<DocKind, "source"> => kind !== "source" && kind !== "none");
}
