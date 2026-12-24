import { createHash } from "node:crypto";
import type { Bilingual, PluginManifest } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { isRecord } from "./words.js";

/** Reads `cocoon-plugin.json` strictly, and tells its author every place to correct. */

export const MANIFEST_NAME = "cocoon-plugin.json";
const MANIFEST_MAX_BYTES = 256 * 1024;
export const PLUGIN_ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

const KEY = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:[-+][0-9A-Za-z.+-]{1,40})?$/;
const HOST = /^(?:\*\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?::\d{1,5})?$/i;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
const PLACEHOLDER = /\$\{([^}]*)\}/g;
/** A Windows device name cannot be a folder. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/;
const KINDS = ["text", "sheet", "slides", "email", "source", "none"];

type Check = (where: string, en: string, fr: string) => void;

class Reader {
  readonly problems: Bilingual[] = [];

  readonly wrong: Check = (where, en, fr) => {
    this.problems.push({ en: `${where}: ${en}`, fr: `${where} : ${fr}` });
  };

  object(value: unknown, where: string, known: string[], required: string[]): Record<string, unknown> | null {
    if (!isRecord(value)) {
      this.wrong(where || "the file", "must be an object", "doit être un objet");
      return null;
    }
    for (const key of Object.keys(value)) {
      if (!known.includes(key)) this.wrong(where ? `${where}.${key}` : key, "is not a known field", "n’est pas un champ connu");
    }
    for (const key of required) {
      if (value[key] === undefined) this.wrong(where ? `${where}.${key}` : key, "is missing", "est manquant");
    }
    return value;
  }

  text(value: unknown, where: string, max: number, pattern?: RegExp, hint?: Bilingual): void {
    if (value === undefined) return;
    if (typeof value !== "string" || !value.trim()) this.wrong(where, "must be a text that is not empty", "doit être un texte non vide");
    else if (value.length > max) this.wrong(where, `is longer than ${max} characters`, `dépasse ${max} caractères`);
    else if (value.includes("\0")) this.wrong(where, "contains a character that is not allowed", "contient un caractère interdit");
    else if (pattern && !pattern.test(value)) this.wrong(where, hint?.en ?? "is not valid", hint?.fr ?? "n’est pas valide");
  }

  both(value: unknown, where: string, max: number): void {
    if (value === undefined) return;
    const words = this.object(value, where, ["en", "fr"], ["en", "fr"]);
    if (!words) return;
    this.text(words.en, `${where}.en`, max);
    this.text(words.fr, `${where}.fr`, max);
  }

  list(value: unknown, where: string, max: number): unknown[] {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      this.wrong(where, "must be a list", "doit être une liste");
      return [];
    }
    if (value.length > max) this.wrong(where, `has more than ${max} entries`, `contient plus de ${max} éléments`);
    return value.slice(0, max);
  }

  unique(values: unknown[], where: string): void {
    const seen = new Set<unknown>();
    for (const value of values) {
      if (value !== undefined && seen.has(value)) this.wrong(where, `« ${String(value)} » is there twice`, `« ${String(value)} » s’y trouve deux fois`);
      seen.add(value);
    }
  }
}

const keyHint: Bilingual = {
  en: "must start with a letter and hold only letters, digits, - and _",
  fr: "doit commencer par une lettre et ne contenir que des lettres, des chiffres, - et _",
};

function readCommands(r: Reader, value: unknown): void {
  const commands = r.list(value, "commands", 40);
  commands.forEach((entry, i) => {
    const where = `commands[${i}]`;
    const fields = ["id", "title", "description", "prompt", "appliesTo"];
    const command = r.object(entry, where, fields, fields);
    if (!command) return;
    r.text(command.id, `${where}.id`, 64, KEY, keyHint);
    r.both(command.title, `${where}.title`, 80);
    r.both(command.description, `${where}.description`, 300);
    r.both(command.prompt, `${where}.prompt`, 8000);
    const kinds = r.list(command.appliesTo, `${where}.appliesTo`, KINDS.length);
    if (command.appliesTo !== undefined && kinds.length === 0) r.wrong(`${where}.appliesTo`, "needs at least one entry", "demande au moins un élément");
    for (const kind of kinds) {
      if (!KINDS.includes(kind as string)) r.wrong(`${where}.appliesTo`, `each entry is one of ${KINDS.join(", ")}`, `chaque élément est l’un de ${KINDS.join(", ")}`);
    }
  });
  r.unique(commands.map((c) => (isRecord(c) ? c.id : undefined)), "commands");
}

function readSettings(r: Reader, value: unknown): Set<string> {
  const settings = r.list(value, "settings", 30);
  const keys = new Set<string>();
  settings.forEach((entry, i) => {
    const where = `settings[${i}]`;
    const setting = r.object(entry, where, ["key", "label", "type", "required", "default"], ["key", "label", "type"]);
    if (!setting) return;
    r.text(setting.key, `${where}.key`, 64, KEY, keyHint);
    if (typeof setting.key === "string") keys.add(setting.key);
    r.both(setting.label, `${where}.label`, 120);
    if (setting.type !== undefined && !["text", "secret", "toggle"].includes(setting.type as string)) {
      r.wrong(`${where}.type`, "must be text, secret or toggle", "doit être text, secret ou toggle");
    }
    if (setting.required !== undefined && typeof setting.required !== "boolean") r.wrong(`${where}.required`, "must be true or false", "doit être true ou false");
    if (setting.default === undefined) return;
    if (setting.type === "secret") r.wrong(`${where}.default`, "a secret cannot have a default", "un secret ne peut pas avoir de valeur par défaut");
    else if (typeof setting.default !== (setting.type === "toggle" ? "boolean" : "string")) r.wrong(`${where}.default`, "does not match the type", "ne correspond pas au type");
    else if (typeof setting.default === "string" && setting.default.length > 4000) r.wrong(`${where}.default`, "is too long", "est trop long");
  });
  r.unique(settings.map((s) => (isRecord(s) ? s.key : undefined)), "settings");
  return keys;
}

function placeholders(r: Reader, text: unknown, where: string, allowed: (name: string) => boolean): void {
  if (typeof text !== "string") return;
  for (const match of text.matchAll(PLACEHOLDER)) {
    if (!allowed(match[1])) r.wrong(where, `« ${match[0]} » cannot be used here`, `« ${match[0]} » ne peut pas être utilisé ici`);
  }
}

function readServers(r: Reader, value: unknown, settings: Set<string>): void {
  if (value === undefined) return;
  if (!isRecord(value)) return r.wrong("mcpServers", "must be an object", "doit être un objet");
  const servers = Object.entries(value);
  if (servers.length > 5) r.wrong("mcpServers", "has more than 5 entries", "contient plus de 5 éléments");
  for (const [id, entry] of servers.slice(0, 5)) {
    const where = `mcpServers.${id}`;
    if (!KEY.test(id)) r.wrong(where, `the name ${keyHint.en}`, `le nom ${keyHint.fr}`);
    const server = r.object(entry, where, ["command", "args", "env"], ["command"]);
    if (!server) continue;
    r.text(server.command, `${where}.command`, 300);
    if (typeof server.command === "string" && !commandIsLocal(server.command)) {
      r.wrong(`${where}.command`, "must be the name of a program, or a path that starts with ${pluginDir}/", "doit être le nom d’un programme, ou un chemin qui commence par ${pluginDir}/");
    }
    r.list(server.args, `${where}.args`, 50).forEach((arg, i) => {
      if (typeof arg !== "string" || arg.length > 2000 || arg.includes("\0")) r.wrong(`${where}.args[${i}]`, "must be a short text", "doit être un texte court");
      // Arguments are visible to every program of the computer: settings go through env only.
      placeholders(r, arg, `${where}.args[${i}]`, (name) => name === "pluginDir");
    });
    if (server.env === undefined) continue;
    if (!isRecord(server.env)) {
      r.wrong(`${where}.env`, "must be an object", "doit être un objet");
      continue;
    }
    if (Object.keys(server.env).length > 50) r.wrong(`${where}.env`, "has more than 50 entries", "contient plus de 50 éléments");
    for (const [name, text] of Object.entries(server.env)) {
      const at = `${where}.env.${name}`;
      if (!ENV_NAME.test(name)) r.wrong(at, "is not a valid name", "n’est pas un nom valide");
      if (typeof text !== "string" || text.length > 4000 || text.includes("\0")) r.wrong(at, "must be a short text", "doit être un texte court");
      placeholders(r, text, at, (p) => p === "pluginDir" || (p.startsWith("setting.") && settings.has(p.slice(8))));
    }
  }
}

function commandIsLocal(command: string): boolean {
  const inside = command.startsWith("${pluginDir}/") ? command.slice("${pluginDir}/".length) : null;
  if (inside !== null) return !inside.includes("\\") && !inside.includes("${") && !inside.split("/").includes("..");
  return /^[A-Za-z0-9_][A-Za-z0-9._+-]*$/.test(command);
}

function readPermissions(r: Reader, value: unknown): void {
  const fields = ["network", "files", "externalActions"];
  const permissions = r.object(value, "permissions", fields, fields);
  if (!permissions) return;
  for (const host of r.list(permissions.network, "permissions.network", 50)) {
    if (typeof host !== "string" || host.length > 253 || !HOST.test(host)) {
      r.wrong("permissions.network", `« ${String(host).slice(0, 80)} » is not the name of a site, such as api.example.org`, `« ${String(host).slice(0, 80)} » n’est pas le nom d’un site, comme api.example.org`);
    }
  }
  if (permissions.files !== undefined && !["none", "read", "write"].includes(permissions.files as string)) {
    r.wrong("permissions.files", "must be none, read or write", "doit être none, read ou write");
  }
  r.list(permissions.externalActions, "permissions.externalActions", 20).forEach((action, i) => {
    r.both(action, `permissions.externalActions[${i}]`, 200);
  });
}

function validateManifest(value: unknown): PluginManifest {
  const r = new Reader();
  const m = r.object(
    value,
    "",
    ["manifestVersion", "id", "name", "version", "description", "author", "license", "homepage", "icon", "commands", "guidance", "mcpServers", "settings", "permissions"],
    ["manifestVersion", "id", "name", "version", "description", "author", "license", "permissions"],
  );
  if (m) {
    if (m.manifestVersion !== undefined && m.manifestVersion !== 1) r.wrong("manifestVersion", "must be 1", "doit être 1");
    r.text(m.id, "id", 64, PLUGIN_ID, {
      en: "must hold only small letters, digits and -, and start and end with a letter or a digit",
      fr: "ne doit contenir que des minuscules, des chiffres et -, et commencer et finir par une lettre ou un chiffre",
    });
    if (typeof m.id === "string" && RESERVED.test(m.id)) r.wrong("id", "this name is reserved", "ce nom est réservé");
    r.both(m.name, "name", 80);
    r.text(m.version, "version", 64, VERSION, { en: "must look like 1.0.0", fr: "doit ressembler à 1.0.0" });
    r.both(m.description, "description", 600);
    r.text(m.author, "author", 120);
    r.text(m.license, "license", 80);
    r.text(m.homepage, "homepage", 500, /^https:\/\/[^\s]+$/, { en: "must start with https://", fr: "doit commencer par https://" });
    r.text(m.icon, "icon", 64, KEY, keyHint);
    readCommands(r, m.commands);
    r.both(m.guidance, "guidance", 4000);
    readServers(r, m.mcpServers, readSettings(r, m.settings));
    readPermissions(r, m.permissions);
  }
  if (r.problems.length) throw manifestError(r.problems);
  return value as PluginManifest;
}

function manifestError(problems: Bilingual[]): GatewayError {
  const shown = problems.slice(0, 5);
  const more = problems.length - shown.length;
  return new GatewayError("bad_request", {
    en: `${MANIFEST_NAME} needs a correction. ${shown.map((p) => p.en).join("; ")}${more ? `; and ${more} more` : ""}.`,
    fr: `${MANIFEST_NAME} est à corriger. ${shown.map((p) => p.fr).join(" ; ")}${more? ` ; et ${more} de plus` : ""}.`,
  });
}

export function parseManifest(bytes: Buffer): PluginManifest {
  if (bytes.length > MANIFEST_MAX_BYTES) throw manifestError([{ en: "the file is larger than 256 KB", fr: "le fichier dépasse 256 Ko" }]);
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 160) : "";
    throw manifestError([{ en: `it is not valid JSON (${detail})`, fr: `ce n’est pas du JSON valide (${detail})` }]);
  }
  return validateManifest(value);
}

/** The same value always gives the same text, whatever the order of its keys. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** What the person accepts: the permissions, what is started, and the standing guidance. */
export function acceptanceDigest(manifest: PluginManifest): string {
  const accepted = { permissions: manifest.permissions, servers: manifest.mcpServers ?? {}, guidance: manifest.guidance ?? null };
  return createHash("sha256").update(canonical(accepted)).digest("hex");
}
