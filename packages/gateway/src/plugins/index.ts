import fs from "node:fs";
import path from "node:path";
import type { Bilingual, Plugin, PluginCommand, PluginManifest, PluginTool } from "@cocoon/shared";
import type { Bus, PluginsPort, Vault } from "../ports.js";
import { GatewayError } from "../ports.js";
import { acceptanceDigest, PLUGIN_ID } from "./manifest.js";
import { McpError, type McpTool } from "./mcp.js";
import { digestOf, LIMITS, manifestOf, putInPlace, readFolder, readZip, tidy, type PackageFile } from "./package.js";
import { PluginServer, TIMINGS, type ServerTimings } from "./server.js";
import { effectiveValues, hideSecrets, keepValues, missingSetting, readValues, shownValues, type Values } from "./settings.js";
import { fail, isRecord, say } from "./words.js";

export interface PluginsDeps {
  vault: Vault;
  bus: Bus;
  dataDir: string;
  bundledDir: string;
  getUpload: (uploadId: string) => { name: string; bytes: Buffer };
  version?: string;
  timings?: Partial<ServerTimings>;
}

/** What is remembered between two starts. The secrets have their own record. */
interface Stored {
  manifest: PluginManifest;
  source: Plugin["source"];
  enabled: boolean;
  accepted: string | null;
  /** What the person last accepted, to show only what changed since. */
  acceptedManifest?: PluginManifest;
  /** Digest of the installed files. Null for what comes with Cocoon. */
  files: string | null;
  installedAt: string;
  values: Values;
  /** The last tools each server listed, so that it only starts when it is used. */
  listed: Record<string, McpTool[]>;
  known: Array<{ name: string; allowed: boolean; readOnly: boolean }>;
}

interface Running {
  servers: Map<string, PluginServer>;
  phase: "ready" | "starting" | "failed";
  error?: Bilingual;
}

interface Entry {
  id: string;
  dir: string;
  stored: Stored;
  tampered: boolean;
  running: Running | null;
}

const ARGS_MAX = 1024 * 1024;
const TAMPERED = say(
  "The files of this plugin changed after it was installed, so it stays off. Install it again.",
  "Les fichiers de ce module ont changé après son installation ; il reste donc désactivé. Installez-le de nouveau.",
);

export function createPlugins(deps: PluginsDeps): PluginsPort {
  return new Plugins(deps);
}

class Plugins implements PluginsPort {
  private readonly dir: string;
  private readonly timings: ServerTimings;
  private readonly entries = new Map<string, Entry>();
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;

  constructor(private readonly deps: PluginsDeps) {
    this.dir = path.join(deps.dataDir, "plugins");
    this.timings = { ...TIMINGS, ...deps.timings };
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    tidy(this.dir);
    this.loadBundled();
    this.loadInstalled();
    for (const entry of this.entries.values()) if (this.isOn(entry)) this.activate(entry, false);
  }

  list(): Plugin[] {
    return [...this.entries.values()].map((entry) => this.view(entry));
  }

  install(input: { path: string } | { uploadId: string }): Promise<Plugin> {
    return this.serial(async () => {
      const files = this.readInput(input);
      const manifest = manifestOf(files);
      const { id } = manifest;
      const before = this.entries.get(id);
      if (before?.stored.source === "bundled") {
        throw fail("not_allowed", `« ${id} » is the name of a plugin that comes with Cocoon. Choose another id.`, `« ${id} » est le nom d’un module fourni avec Cocoon. Choisissez un autre id.`);
      }
      const same = before !== undefined && before.stored.accepted !== null && before.stored.accepted === acceptanceDigest(manifest);
      if (before) await this.deactivate(before);
      try {
        putInPlace(this.dir, id, files);
      } catch {
        if (before && this.isOn(before)) this.activate(before, false);
        throw fail("internal", "The plugin could not be copied. Check the space left on this computer.", "Le module n’a pas pu être copié. Vérifiez l’espace libre sur cet ordinateur.");
      }
      const stored: Stored = {
        manifest,
        source: "installed",
        enabled: same && before.stored.enabled,
        accepted: same ? before.stored.accepted : null,
        acceptedManifest: same ? manifest : before?.stored.acceptedManifest,
        files: digestOf(files),
        installedAt: new Date().toISOString(),
        values: before ? keepValues(before.stored.manifest, manifest, before.stored.values) : {},
        listed: same ? before.stored.listed : {},
        known: same ? before.stored.known : [],
      };
      const secrets = before ? keepValues(before.stored.manifest, manifest, this.secrets(id)) : {};
      this.writeSecrets(id, secrets);
      if (missingSetting(manifest, stored.values, secrets)) stored.enabled = false;
      const entry: Entry = { id, dir: path.join(this.dir, id), stored, tampered: false, running: null };
      this.entries.set(id, entry);
      if (this.isOn(entry)) this.activate(entry, true);
      return this.publish(entry);
    });
  }

  accept(id: string): Promise<Plugin> {
    return this.serial(async () => {
      const entry = this.entry(id);
      this.refuseTampered(entry);
      const digest = acceptanceDigest(entry.stored.manifest);
      if (entry.stored.accepted === digest) return this.view(entry);
      Object.assign(entry.stored, { accepted: digest, acceptedManifest: entry.stored.manifest, enabled: false, listed: {}, known: [] });
      return this.publish(entry);
    });
  }

  patch(id: string, input: { enabled?: boolean; settings?: Values; tools?: Record<string, boolean> }): Promise<Plugin> {
    return this.serial(async () => {
      const entry = this.entry(id);
      const { stored } = entry;
      const { manifest } = stored;
      if (!isRecord(input) || (input.enabled !== undefined && typeof input.enabled !== "boolean")) {
        throw fail("bad_request", "This change cannot be read.", "Ce changement est illisible.");
      }
      // Everything is checked before anything changes.
      const values = { ...stored.values };
      const secrets = { ...this.secrets(id) };
      const typed = input.settings === undefined ? [] : [...readValues(manifest, input.settings)];
      for (const [setting, value] of typed) {
        const into = setting.type === "secret" ? secrets : values;
        if (value === null) delete into[setting.key];
        else into[setting.key] = value;
      }
      const known = this.readTools(entry, input.tools);
      const missing = missingSetting(manifest, values, secrets);
      if (input.enabled) {
        this.refuseTampered(entry);
        if (!this.isAccepted(entry)) throw fail("not_allowed", "Read and accept what this plugin may do first.", "Lisez et acceptez d’abord ce que ce module peut faire.");
        if (missing) throw fail("bad_request", `Fill in « ${missing.label.en} » first.`, `Remplissez d’abord « ${missing.label.fr} ».`);
      }

      const wasOn = this.isOn(entry);
      Object.assign(stored, { values, known, enabled: (input.enabled ?? stored.enabled) && !missing });
      if (typed.length) this.writeSecrets(id, secrets);
      // Turning on again is also how a person retries after a failure.
      const restart = typed.length > 0 || (input.enabled === true && entry.running?.phase === "failed");
      if (wasOn && (!stored.enabled || restart)) await this.deactivate(entry);
      if (this.isOn(entry) && !entry.running) this.activate(entry, true);
      return this.publish(entry);
    });
  }

  remove(id: string): Promise<void> {
    return this.serial(async () => {
      const entry = this.entry(id);
      if (entry.stored.source === "bundled") throw fail("not_allowed", "This plugin comes with Cocoon. You can turn it off.", "Ce module est fourni avec Cocoon. Vous pouvez le désactiver.");
      await this.deactivate(entry);
      fs.rmSync(entry.dir, { recursive: true, force: true });
      this.deps.vault.remove(`plugins/${id}`);
      this.deps.vault.remove(`plugin-secrets/${id}`);
      this.entries.delete(id);
      this.deps.bus.emit({ type: "plugin_deleted", pluginId: id });
    });
  }

  command(pluginId: string, commandId: string): PluginCommand {
    const entry = this.entry(pluginId);
    if (!this.isOn(entry)) throw this.offError(entry);
    const command = entry.stored.manifest.commands?.find((c) => c.id === commandId);
    if (!command) throw fail("not_found", "This command does not exist in the plugin.", "Cette commande n’existe pas dans le module.");
    return command;
  }

  guidance(locale: "en" | "fr"): string[] {
    return [...this.entries.values()].flatMap((e) => (this.isOn(e) && e.stored.manifest.guidance ? [e.stored.manifest.guidance[locale]] : []));
  }

  tools(): ReturnType<PluginsPort["tools"]> {
    return [...this.entries.values()].flatMap((entry) => {
      if (entry.running?.phase !== "ready") return [];
      return this.toolsOf(entry)
        .filter((t) => t.allowed)
        .map(({ name, description, readOnly, inputSchema }) => ({ pluginId: entry.id, name, description, readOnly, inputSchema }));
    });
  }

  async call(pluginId: string, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{ text: string; isError: boolean }> {
    const entry = this.entry(pluginId);
    const tool = this.toolsOf(entry).find((t) => t.name === name);
    const server = tool && entry.running?.servers.get(tool.serverId);
    if (!this.isOn(entry)) throw this.offError(entry);
    if (!tool || !server) throw fail("not_found", "This tool does not exist in the plugin.", "Cet outil n’existe pas dans le module.");
    if (!tool.allowed) throw fail("not_allowed", `You turned off « ${name} » in this plugin.`, `« ${name} » est désactivé dans ce module.`);
    if (!isRecord(args)) throw fail("bad_request", "The request to the plugin cannot be read.", "La demande faite au module est illisible.");
    if (JSON.stringify(args).length > ARGS_MAX) throw fail("too_large", "The request to the plugin is too large.", "La demande faite au module est trop volumineuse.");
    try {
      return await server.call(name, args, signal);
    } catch (error) {
      if (error instanceof McpError) throw new GatewayError("internal", failureWords(error, ""));
      throw error;
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    await this.queue;
    await Promise.all([...this.entries.values()].map((entry) => this.deactivate(entry)));
  }

  /* ───────── Loading ───────── */

  private loadBundled(): void {
    if (!fs.existsSync(this.deps.bundledDir)) return;
    for (const item of fs.readdirSync(this.deps.bundledDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (!item.isDirectory() || !PLUGIN_ID.test(item.name)) continue;
      const dir = path.join(this.deps.bundledDir, item.name);
      let manifest: PluginManifest;
      try {
        manifest = manifestOf(readFolder(dir));
        if (manifest.id !== item.name) throw new Error(`its id is not « ${item.name} »`);
      } catch (error) {
        // One broken plugin must not keep Cocoon from opening.
        console.warn(`Plugin ${item.name}: ${(error as Error).message}`);
        continue;
      }
      const digest = acceptanceDigest(manifest);
      const before = this.deps.vault.read<Stored>(`plugins/${item.name}`);
      const stored: Stored =
        before?.source === "bundled"
          ? { ...before, manifest, values: keepValues(before.manifest, manifest, before.values) }
          : { manifest, source: "bundled", enabled: false, accepted: digest, acceptedManifest: manifest, files: null, installedAt: new Date().toISOString(), values: {}, listed: {}, known: [] };
      if (stored.accepted === digest) stored.acceptedManifest = manifest;
      this.add(item.name, dir, stored, false);
    }
  }

  private loadInstalled(): void {
    const found: Array<{ id: string; stored: Stored }> = [];
    for (const name of this.deps.vault.list("plugins")) {
      const id = name.split("/").pop() ?? "";
      if (!PLUGIN_ID.test(id) || this.entries.has(id)) continue;
      const stored = this.deps.vault.read<Stored>(`plugins/${id}`);
      if (stored?.source === "installed") found.push({ id, stored });
    }
    found.sort((a, b) => a.stored.installedAt.localeCompare(b.stored.installedAt));
    for (const { id, stored } of found) {
      const dir = path.join(this.dir, id);
      this.add(id, dir, stored, !sameFiles(dir, stored.files));
    }
  }

  private add(id: string, dir: string, stored: Stored, tampered: boolean): void {
    const entry: Entry = { id, dir, stored, tampered, running: null };
    if (tampered || !this.isAccepted(entry) || missingSetting(stored.manifest, stored.values, this.secrets(id))) stored.enabled = false;
    this.entries.set(id, entry);
    this.deps.vault.write(`plugins/${id}`, stored);
  }

  private readInput(input: unknown): PackageFile[] {
    if (isRecord(input) && typeof input.uploadId === "string") return readZip(this.deps.getUpload(input.uploadId).bytes);
    if (!isRecord(input) || typeof input.path !== "string" || !path.isAbsolute(input.path) || input.path.includes("\0")) {
      throw fail("bad_request", "Choose the folder or the zip file of a plugin.", "Choisissez le dossier ou le fichier zip d’un module.");
    }
    try {
      const real = fs.realpathSync(input.path);
      const stat = fs.statSync(real);
      if (stat.isDirectory()) return readFolder(real);
      if (stat.isFile() && real.toLowerCase().endsWith(".zip")) {
        if (stat.size > LIMITS.totalBytes) throw fail("too_large", "This zip file is larger than 60 MB.", "Ce fichier zip dépasse 60 Mo.");
        return readZip(fs.readFileSync(real));
      }
    } catch (error) {
      if (error instanceof GatewayError) throw error;
      throw fail("not_found", "This folder cannot be read. Check that it is still there.", "Ce dossier est illisible. Vérifiez qu’il existe toujours.");
    }
    throw fail("bad_request", "A plugin is a folder or a zip file.", "Un module est un dossier ou un fichier zip.");
  }

  /* ───────── Servers ───────── */

  /** `list`: start the servers now to learn their tools. Else only those never listed start. */
  private activate(entry: Entry, list: boolean): void {
    const { manifest, listed } = entry.stored;
    const running: Running = { servers: new Map(), phase: "ready" };
    entry.running = running;
    const current = () => entry.running === running && !this.disposed;
    for (const [serverId, spec] of Object.entries(manifest.mcpServers ?? {})) {
      const server = new PluginServer({
        spec,
        dir: entry.dir,
        version: this.deps.version ?? "0",
        timings: this.timings,
        settings: () => effectiveValues(manifest, entry.stored.values, this.secrets(entry.id)),
        verify: () => {
          if (entry.stored.files === null || sameFiles(entry.dir, entry.stored.files)) return;
          entry.tampered = true;
          entry.stored.enabled = false;
          throw new Error(TAMPERED.en);
        },
        onTools: (tools) => {
          if (current() && this.learn(entry, serverId, tools) && running.phase !== "starting") this.publish(entry);
        },
        onFailed: (error, output) => {
          if (!current()) return;
          running.phase = "failed";
          running.error = failureWords(error, hideSecrets(output, this.secrets(entry.id)));
          this.publish(entry);
        },
      });
      running.servers.set(serverId, server);
    }
    const toStart = [...running.servers].filter(([id]) => list || !Object.hasOwn(listed, id));
    if (!toStart.length) return;
    running.phase = "starting";
    void Promise.allSettled(toStart.map(([, server]) => server.ensure())).then(() => {
      if (!current() || running.phase !== "starting") return;
      running.phase = "ready";
      this.publish(entry);
    });
  }

  private async deactivate(entry: Entry): Promise<void> {
    const { running } = entry;
    entry.running = null;
    if (running) await Promise.all([...running.servers.values()].map((server) => server.stop()));
  }

  /** Remembers the tools of a server. True when something changed. */
  private learn(entry: Entry, serverId: string, tools: McpTool[]): boolean {
    const { stored } = entry;
    const first = !Object.hasOwn(stored.listed, serverId);
    if (!first && JSON.stringify(stored.listed[serverId]) === JSON.stringify(tools)) return false;
    stored.listed[serverId] = tools;
    for (const tool of tools) {
      const known = stored.known.find((k) => k.name === tool.name);
      if (!known) {
        // What was not there when the person said yes waits for them, unless it only reads.
        stored.known.push({ name: tool.name, allowed: first || tool.readOnly, readOnly: tool.readOnly });
      } else if (known.readOnly && !tool.readOnly) {
        known.readOnly = false;
        known.allowed = false;
      }
    }
    this.deps.vault.write(`plugins/${entry.id}`, stored);
    return true;
  }

  private toolsOf(entry: Entry): Array<PluginTool & { inputSchema: Record<string, unknown> }> {
    const { manifest, listed, known } = entry.stored;
    const out = new Map<string, PluginTool & { inputSchema: Record<string, unknown> }>();
    for (const serverId of Object.keys(manifest.mcpServers ?? {})) {
      for (const tool of Object.hasOwn(listed, serverId) ? listed[serverId] : []) {
        const memory = known.find((k) => k.name === tool.name);
        if (out.has(tool.name) || !memory) continue;
        // A tool first seen as one that acts keeps asking, even if it later says it only reads.
        out.set(tool.name, { ...tool, serverId, readOnly: tool.readOnly && memory.readOnly, allowed: memory.allowed });
      }
    }
    return [...out.values()];
  }

  /* ───────── Small things ───────── */

  private readTools(entry: Entry, tools: unknown): Stored["known"] {
    const known = entry.stored.known.map((k) => ({ ...k }));
    if (tools === undefined) return known;
    if (!isRecord(tools)) throw fail("bad_request", "This change cannot be read.", "Ce changement est illisible.");
    for (const [name, allowed] of Object.entries(tools)) {
      const tool = known.find((k) => k.name === name);
      if (!tool || typeof allowed !== "boolean") throw fail("bad_request", `This plugin has no tool « ${name.slice(0, 60)} ».`, `Ce module n’a pas d’outil « ${name.slice(0, 60)} ».`);
      tool.allowed = allowed;
    }
    return known;
  }

  private view(entry: Entry): Plugin {
    const { stored, running } = entry;
    const error = entry.tampered ? TAMPERED : running?.error;
    const state = this.stateOf(entry);
    const previous = state === "review" ? stored.acceptedManifest : undefined;
    return structuredClone({
      id: entry.id,
      manifest: stored.manifest,
      source: stored.source,
      enabled: this.isOn(entry),
      state,
      tools: this.toolsOf(entry).map(({ name, serverId, description, readOnly, allowed }) => ({ name, serverId, description, readOnly, allowed })),
      settingsValues: shownValues(stored.manifest, stored.values, this.secrets(entry.id)),
      ...(error ? { error } : {}),
      ...(previous ? { previous } : {}),
      installedAt: stored.installedAt,
    });
  }

  private stateOf(entry: Entry): Plugin["state"] {
    if (entry.tampered) return "failed";
    if (!this.isAccepted(entry)) return "review";
    if (entry.running) return entry.running.phase;
    // What comes with Cocoon is ready to be turned on: there is nothing to accept.
    return entry.stored.source === "bundled" ? "ready" : "off";
  }

  private isAccepted(entry: Entry): boolean {
    return entry.stored.accepted === acceptanceDigest(entry.stored.manifest);
  }

  private isOn(entry: Entry): boolean {
    return entry.stored.enabled && !entry.tampered && this.isAccepted(entry);
  }

  private refuseTampered(entry: Entry): void {
    if (entry.tampered) throw new GatewayError("not_allowed", TAMPERED);
  }

  private offError(entry: Entry): GatewayError {
    const { en, fr } = entry.stored.manifest.name;
    return fail("not_allowed", `The plugin « ${en} » is off. Turn it on in Plugins.`, `Le module « ${fr} » est désactivé. Activez-le dans Modules.`);
  }

  private entry(id: string): Entry {
    const entry = this.entries.get(id);
    if (!entry) throw fail("not_found", "This plugin is not installed.", "Ce module n’est pas installé.");
    return entry;
  }

  private publish(entry: Entry): Plugin {
    this.deps.vault.write(`plugins/${entry.id}`, entry.stored);
    const plugin = this.view(entry);
    this.deps.bus.emit({ type: "plugin", plugin });
    return plugin;
  }

  private secrets(id: string): Values {
    return this.deps.vault.read<Values>(`plugin-secrets/${id}`) ?? {};
  }

  private writeSecrets(id: string, secrets: Values): void {
    if (Object.keys(secrets).length) this.deps.vault.write(`plugin-secrets/${id}`, secrets);
    else this.deps.vault.remove(`plugin-secrets/${id}`);
  }

  /** One change at a time: two installations of one plugin never cross. */
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => {
      if (this.disposed) throw fail("internal", "Cocoon is closing.", "Cocoon se ferme.");
      return work();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}

function sameFiles(dir: string, digest: string | null): boolean {
  try {
    return digestOf(readFolder(dir)) === digest;
  } catch {
    return false;
  }
}

function failureWords(error: McpError, output: string): Bilingual {
  const said = output ? output.slice(-300).trim() : "";
  const more = said ? { en: ` It said: ${said}`, fr: ` Il a répondu : ${said}` } : { en: "", fr: "" };
  switch (error.reason) {
    case "not_found":
      return say("The program this plugin needs is not on this computer.", "Le programme dont ce module a besoin n’est pas sur cet ordinateur.");
    case "tampered":
      return TAMPERED;
    case "start_timeout":
      return say(`The plugin did not start in time.${more.en}`, `Le module n’a pas démarré à temps.${more.fr}`);
    case "timeout":
      return say("The plugin did not answer in time.", "Le module n’a pas répondu à temps.");
    case "stopped":
      return say("The plugin was turned off.", "Le module a été désactivé.");
    case "protocol":
      return say(`The plugin gave an answer Cocoon cannot read.${more.en}`, `Le module a donné une réponse que Cocoon ne peut pas lire.${more.fr}`);
    case "crashed":
      return say(`The plugin stopped by itself.${more.en}`, `Le module s’est arrêté tout seul.${more.fr}`);
  }
}
