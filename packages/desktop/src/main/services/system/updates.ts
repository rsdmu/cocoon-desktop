import fs from "node:fs";
import path from "node:path";
import { newId, type UpdateStatus } from "@cocoon/shared";
import type { CocoonUpdater, RollbackRecord } from "../../updater.js";
import { GatewayError, type DocsPort, type SettingsPort, type SystemPort } from "@cocoon/gateway";
import { NO_PREVIOUS } from "./previous.js";

export interface UpdatesDeps {
  updater: Pick<CocoonUpdater, "getStatus" | "setOptIn" | "verifyLocalManifest" | "rollbackLastUpdate">;
  dataDir: string;
  version: string;
  getUpload: DocsPort["getUpload"];
  settings: Pick<SettingsPort, "get">;
}

const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;

/** 1.10.0 is newer than 1.9.2, and 1.2.0 than 1.2.0-beta. */
function isNewer(candidate: string, current: string): boolean {
  const parse = (version: string) => {
    const [numbers, label = ""] = version.trim().replace(/^v/i, "").split("+")[0].split(/-(.*)/s);
    return { numbers: numbers.split(".").map((part) => Number.parseInt(part, 10) || 0), label };
  };
  const a = parse(candidate);
  const b = parse(current);
  for (let i = 0; i < Math.max(a.numbers.length, b.numbers.length); i += 1) {
    const gap = (a.numbers[i] ?? 0) - (b.numbers[i] ?? 0);
    if (gap !== 0) return gap > 0;
  }
  if (!a.label || !b.label) return !a.label && Boolean(b.label);
  return a.label.localeCompare(b.label, "en", { numeric: true }) > 0;
}

/** What a manifest says of itself, read with care: it comes from a file the person chose. */
function readManifest(bytes: Buffer): NonNullable<UpdateStatus["available"]> | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(bytes.toString("utf-8")) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || typeof raw.version !== "string") return null;
  const version = raw.version.trim();
  if (!/^v?\d+(\.\d+){0,3}([-+][\w.+-]{1,40})?$/.test(version)) return null;
  const notes = (raw.notes ?? {}) as Record<string, unknown>;
  const note = (locale: "en" | "fr") =>
    (typeof raw.notes === "string" ? raw.notes : typeof notes?.[locale] === "string" ? (notes[locale] as string) : "").slice(0, 4000);
  const size = [raw.sizeBytes, raw.size].find((value) => typeof value === "number" && Number.isFinite(value) && value >= 0);
  return { version, notes: { en: note("en"), fr: note("fr") }, sizeBytes: (size as number | undefined) ?? 0 };
}

/** Updates come from a file the person chose, and only once they turned them on. */
export function createUpdates(deps: UpdatesDeps): Pick<SystemPort, "updates" | "checkUpdate" | "rollbackUpdate"> {
  const { updater, settings } = deps;
  let available: UpdateStatus["available"] = null;
  let currentVersion = deps.version;

  const lastBackup = (): RollbackRecord | undefined =>
    updater.getStatus().rollbackHistory.find(
      (record) => !record.rolledBackAt && record.backupDir && record.targetInstallDir && fs.existsSync(record.backupDir),
    );

  const updates = (): UpdateStatus => {
    const optIn = settings.get().updatesOptIn;
    const state = updater.getStatus();
    const previous = lastBackup();
    return {
      currentVersion,
      optIn,
      available: optIn ? available : null,
      canRollback: Boolean(previous),
      previousVersion: previous?.previousVersion ?? null,
      lastCheckedAt: state.lastCheckedAt,
    };
  };

  return {
    updates,

    async checkUpdate(uploadId) {
      if (!settings.get().updatesOptIn) {
        throw new GatewayError("not_allowed", {
          en: "Allow updates in Settings first.",
          fr: "Autorisez d’abord les mises à jour dans les réglages.",
        });
      }
      const { bytes } = deps.getUpload(uploadId);
      const found = bytes.length <= MAX_MANIFEST_BYTES ? readManifest(bytes) : null;
      if (!found) {
        throw new GatewayError("bad_request", {
          en: "Not an update file. Choose another.",
          fr: "Ce n’est pas un fichier de mise à jour. Choisissez-en un autre.",
        });
      }
      const file = path.join(deps.dataDir, `${newId("manifest")}.json`);
      fs.writeFileSync(file, bytes, { mode: 0o600 });
      try {
        updater.setOptIn(true);
        const result = updater.verifyLocalManifest(file);
        available = result.checked && isNewer(found.version, currentVersion) ? found : null;
      } finally {
        fs.rmSync(file, { force: true });
      }
      return updates();
    },

    async rollbackUpdate() {
      const record = lastBackup();
      if (!record?.targetInstallDir) throw new GatewayError("not_found", NO_PREVIOUS);
      const result = updater.rollbackLastUpdate(record.targetInstallDir);
      if (!result.ok) {
        throw new GatewayError("internal", {
          en: "Previous version not restored. Nothing changed.",
          fr: "Version précédente non rétablie. Rien n’a changé.",
        });
      }
      currentVersion = result.restoredVersion ?? currentVersion;
      available = null;
      return updates();
    },
  };
}
