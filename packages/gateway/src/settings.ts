import os from "node:os";
import path from "node:path";
import { DEFAULT_SETTINGS, type Settings } from "@cocoon/shared";
import { GatewayError, type Bus, type SettingsPort, type Vault } from "./ports.js";

const RECORD = "app/settings";

type Check<K extends keyof Settings> = (value: unknown, current: Settings[K]) => Settings[K] | undefined;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const oneOf =
  <T extends string | number | null>(...allowed: T[]) =>
  (value: unknown): T | undefined =>
    allowed.find((item) => item === value);

const bool = (value: unknown): boolean | undefined => (typeof value === "boolean" ? value : undefined);

/** Text without control characters, cut at a length. Lines are kept only where they make sense. */
function text(value: unknown, max: number, lines = false): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = lines
    ? value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    : value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return clean.slice(0, max);
}

function folder(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 4096 || value.includes("\0")) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return "";
  const whole = /^~(?=$|[\\/])/.test(trimmed) ? path.join(os.homedir(), trimmed.slice(1)) : trimmed;
  return path.isAbsolute(whole) ? path.normalize(whole) : undefined;
}

function terminology(value: unknown): Settings["terminology"] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const out: Settings["terminology"] = [];
  for (const item of value) {
    if (!isRecord(item)) return undefined;
    const use = text(item.use, 120);
    const insteadOf = text(item.insteadOf, 120);
    if (use === undefined || insteadOf === undefined) return undefined;
    const pair = `${use}\n${insteadOf}`;
    if (!use || seen.has(pair)) continue;
    seen.add(pair);
    out.push({ use, insteadOf });
  }
  return out.slice(0, 200);
}

/** « Mod+Shift+Z »: known names only; an empty one turns the shortcut off. */
function shortcuts(value: unknown, current: Settings["shortcuts"]): Settings["shortcuts"] | undefined {
  if (!isRecord(value)) return undefined;
  const out = { ...current };
  for (const [name, keys] of Object.entries(value)) {
    if (!Object.hasOwn(DEFAULT_SETTINGS.shortcuts, name)) return undefined;
    if (typeof keys !== "string" || !/^(?:(?:(?:Mod|Ctrl|Alt|Shift|Meta)\+)*[^\s+]{1,20}|(?:(?:Mod|Ctrl|Alt|Shift|Meta)\+)+\+)?$/.test(keys)) return undefined;
    out[name] = keys;
  }
  return out;
}

const CHECKS: { [K in keyof Settings]: Check<K> } = {
  locale: oneOf("en", "fr"),
  theme: oneOf("system", "light", "dark"),
  textSize: oneOf("normal", "large", "larger"),
  tone: oneOf("neutral", "warm", "formal", "plain"),
  terminology,
  letterhead: (value, current) => {
    if (!isRecord(value)) return undefined;
    const name = value.name === undefined ? current.name : text(value.name, 200);
    const signature = value.signature === undefined ? current.signature : text(value.signature, 2000, true);
    return name === undefined || signature === undefined ? undefined : { name, signature };
  },
  saveFolder: folder,
  exportStyle: oneOf("clean", "marked"),
  keepHistoryDays: oneOf(null, 0, 30, 90, 365),
  shortcuts,
  onboarded: bool,
  nameAsked: bool,
  useMemory: bool,
  memoryOnPhone: bool,
  memoryDaily: bool,
};

const isKey = (key: string): key is keyof Settings => Object.hasOwn(CHECKS, key);

const refused = (key: string): GatewayError =>
  new GatewayError("bad_request", {
    en: `This value cannot be used for the setting “${key}”.`,
    fr: `Cette valeur ne convient pas au réglage « ${key} ».`,
  });

function setChecked<K extends keyof Settings>(target: Settings, key: K, value: unknown): boolean {
  const next = (CHECKS[key] as Check<K>)(value, target[key]);
  if (next === undefined) return false;
  target[key] = next;
  return true;
}

export function createSettings({
  vault,
  bus,
  defaultSaveFolder,
}: {
  vault: Vault;
  bus: Bus;
  defaultSaveFolder: string;
}): SettingsPort {
  // An empty save folder means « the default one », so a moved home folder still works.
  let stored: Settings = structuredClone(DEFAULT_SETTINGS);
  const saved = vault.read<unknown>(RECORD);
  if (isRecord(saved)) {
    for (const [key, value] of Object.entries(saved)) if (isKey(key)) setChecked(stored, key, value);
    // Before « until I delete them », 90 days were written for everybody: nobody can say who chose them, so nothing is deleted.
    if (saved.keepHistoryDays === 90 && saved.daysChosen !== true) stored.keepHistoryDays = null;
  }

  const get = (): Settings => {
    const copy = structuredClone(stored);
    return { ...copy, saveFolder: copy.saveFolder || defaultSaveFolder };
  };

  const keep = (next: Settings): Settings => {
    vault.write(RECORD, { ...next, daysChosen: true });
    stored = next;
    const settings = get();
    bus.emit({ type: "settings", settings });
    return settings;
  };

  return {
    get,
    patch(values) {
      if (!isRecord(values)) throw refused("");
      const next = structuredClone(stored);
      for (const [key, value] of Object.entries(values)) {
        if (value === undefined) continue;
        if (!isKey(key) || !setChecked(next, key, value)) throw refused(key.slice(0, 40));
      }
      return keep(next);
    },
    reset(keys) {
      const next = structuredClone(stored);
      const defaults = structuredClone(DEFAULT_SETTINGS);
      if (keys !== undefined && !Array.isArray(keys)) throw refused("");
      for (const key of keys ?? Object.keys(CHECKS)) {
        if (typeof key !== "string" || !isKey(key)) throw refused(String(key).slice(0, 40));
        // A full reset does not bring the welcome back; only naming it does.
        if (key === "onboarded" && !keys) continue;
        Object.assign(next, { [key]: defaults[key] });
      }
      return keep(next);
    },
  };
}
