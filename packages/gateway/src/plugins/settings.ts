import type { PluginManifest } from "@cocoon/shared";
import { fail, isRecord } from "./words.js";

/** Values of a plugin's settings. Secrets live apart and are only ever shown as « set ». */

export type Values = Record<string, string | boolean>;

/** What a filled secret looks like outside. Sent back unchanged, it changes nothing. */
const SECRET_SHOWN = "set";
const MAX = 4000;

type Setting = NonNullable<PluginManifest["settings"]>[number];

const settingsOf = (manifest: PluginManifest): Setting[] => manifest.settings ?? [];

/** Checks what was typed. Null means: forget this value. */
export function readValues(manifest: PluginManifest, input: unknown): Map<Setting, string | boolean | null> {
  if (!isRecord(input)) throw fail("bad_request", "The settings cannot be read.", "Les réglages sont illisibles.");
  const read = new Map<Setting, string | boolean | null>();
  for (const [key, value] of Object.entries(input)) {
    const setting = settingsOf(manifest).find((s) => s.key === key);
    if (!setting) throw fail("bad_request", `This plugin has no setting « ${key.slice(0, 60)} ».`, `Ce module n’a pas de réglage « ${key.slice(0, 60)} ».`);
    const { en, fr } = setting.label;
    if (setting.type === "toggle") {
      if (typeof value !== "boolean") throw fail("bad_request", `« ${en} » is on or off.`, `« ${fr} » est activé ou désactivé.`);
      read.set(setting, value);
      continue;
    }
    if (setting.type === "secret" && value === SECRET_SHOWN) continue;
    if (typeof value !== "string" || value.includes("\0")) throw fail("bad_request", `« ${en} » must be a text.`, `« ${fr} » doit être un texte.`);
    if (value.length > MAX) throw fail("too_large", `« ${en} » is too long.`, `« ${fr} » est trop long.`);
    read.set(setting, value.trim() === "" ? null : value.trim());
  }
  return read;
}

/** The values a server receives: what the person gave, else the default. */
export function effectiveValues(manifest: PluginManifest, values: Values, secrets: Values): Values {
  const out: Values = {};
  for (const setting of settingsOf(manifest)) {
    const from = setting.type === "secret" ? secrets : values;
    const value = Object.hasOwn(from, setting.key) ? from[setting.key] : setting.default;
    if (value !== undefined) out[setting.key] = value;
  }
  return out;
}

export function shownValues(manifest: PluginManifest, values: Values, secrets: Values): Values {
  const out = effectiveValues(manifest, values, secrets);
  for (const setting of settingsOf(manifest)) {
    if (setting.type === "secret" && Object.hasOwn(out, setting.key)) out[setting.key] = SECRET_SHOWN;
  }
  return out;
}

export function missingSetting(manifest: PluginManifest, values: Values, secrets: Values): Setting | undefined {
  const given = effectiveValues(manifest, values, secrets);
  return settingsOf(manifest).find((s) => s.required && s.type !== "toggle" && !Object.hasOwn(given, s.key));
}

/** After a new version: keeps the values whose setting still exists with the same type. */
export function keepValues(before: PluginManifest, after: PluginManifest, values: Values): Values {
  const kept = settingsOf(after).filter((s) => Object.hasOwn(values, s.key) && settingsOf(before).some((b) => b.key === s.key && b.type === s.type));
  return Object.fromEntries(kept.map((s) => [s.key, values[s.key]]));
}

/** A server may print its own secret in an error. It is not repeated. */
export function hideSecrets(text: string, secrets: Values): string {
  let out = text;
  for (const secret of Object.values(secrets)) {
    if (typeof secret === "string" && secret.length >= 4) out = out.replaceAll(secret, "•••");
  }
  return out;
}
