import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectHardware, selectTierAndVariant } from "@cocoon/hardware";
import {
  findVariantInManifest,
  loadModelManifest,
  type VersionedModelManifest,
} from "@cocoon/model-manager";
import { MODEL_TIERS, type DiagnosticsInfo, type TierId } from "@cocoon/shared";
import type { RuntimePaths } from "./runtimePaths.js";

export function parsePreferredTierEnv(): TierId | undefined {
  const raw = (process.env.COCOON_TIER ?? "").trim().toLowerCase();
  if (raw === "small" || raw === "medium" || raw === "large") {
    return raw;
  }
  return undefined;
}

function tryLoadManifest(paths: RuntimePaths): VersionedModelManifest | null {
  try {
    if (fs.existsSync(paths.manifestPath)) {
      return loadModelManifest(paths.manifestPath);
    }
  } catch {
    // Fallback gracefully when manifest is absent or unreadable.
  }
  return null;
}

/** Without a manifest: the largest model on the disk, or what the memory allows. */
function detectTier(paths: RuntimePaths): TierId {
  const envTier = parsePreferredTierEnv();
  if (envTier) return envTier;

  for (const candidate of ["large", "medium", "small"] as const) {
    const candidatePath = path.join(
      paths.modelsDir,
      MODEL_TIERS[candidate].modelFilename,
    );
    if (fs.existsSync(candidatePath)) {
      return candidate;
    }
  }
  const ramGb = Math.round(os.totalmem() / 1024 ** 3);
  if (ramGb >= 24) return "large";
  if (ramGb >= 14) return "medium";
  return "small";
}

/** What « About this computer » shows: the model, the engine and the machine they run on. */
export function readDiagnostics(
  paths: RuntimePaths,
  appVersion: string,
  approvedFolderCount: number,
  offlineMode: boolean,
): DiagnosticsInfo {
  const preferredTier = parsePreferredTierEnv();
  const targetDir = fs.existsSync(paths.modelsDir)
    ? paths.modelsDir
    : paths.dataDir;
  const hardware = detectHardware({ targetDir });
  const manifest = tryLoadManifest(paths);

  let tier: TierId;
  let modelFilename: string;
  let modelLicense: string;
  let contextTokens: number;
  let executionMode: "cpu" | "auto_gpu";
  let modelLoaded = false;

  if (manifest) {
    const recommendation = selectTierAndVariant(hardware, manifest, preferredTier, {
      alreadyInstalledOnDisk: true,
    });
    tier = recommendation.tier;
    const tierEntry = manifest.tiers[tier];
    const selectedVariant = findVariantInManifest(
      manifest,
      tier,
      recommendation.variantId,
    );
    const primaryFile = selectedVariant.files.find((file) => file.role === "model");

    modelFilename = primaryFile?.filename ?? MODEL_TIERS[tier].modelFilename;
    modelLicense = tierEntry.license;
    contextTokens = tierEntry.defaultContextTokens;
    executionMode = recommendation.executionMode === "gpu" ? "auto_gpu" : "cpu";

    // Check whether the recommended variant (or any variant for this tier) is present on disk.
    const checkVariantOnDisk = (variantFiles: typeof selectedVariant.files): boolean =>
      variantFiles.every((file) =>
        fs.existsSync(path.join(paths.modelsDir, file.filename)),
      );

    if (checkVariantOnDisk(selectedVariant.files)) {
      modelLoaded = true;
    } else {
      const installedVariant = tierEntry.variants.find((variant) =>
        checkVariantOnDisk(variant.files),
      );
      if (installedVariant) {
        const installedPrimary = installedVariant.files.find(
          (file) => file.role === "model",
        );
        if (installedPrimary) {
          modelFilename = installedPrimary.filename;
        }
        modelLoaded = true;
      }
    }
  } else {
    tier = detectTier(paths);
    const spec = MODEL_TIERS[tier];
    modelFilename = spec.modelFilename;
    modelLicense = spec.modelLicense;
    contextTokens = spec.defaultContextTokens;
    executionMode = hardware.gpu.available ? "auto_gpu" : "cpu";
    modelLoaded = fs.existsSync(path.join(paths.modelsDir, spec.modelFilename));
  }

  const envModelPath = process.env.COCOON_MODEL_PATH?.trim();
  if (envModelPath && fs.existsSync(envModelPath)) {
    modelFilename = path.basename(envModelPath);
    modelLoaded = true;
  }

  return {
    appVersion,
    tier,
    platform: process.platform,
    arch: process.arch,
    totalRamGb: Math.max(1, Math.round(hardware.totalRamGb)),
    cpuCores: hardware.cpuCores,
    runtimeEngine: "llama.cpp (local)",
    runtimeVersion: "b13171",
    modelFilename,
    modelLicense,
    modelLoaded,
    executionMode,
    contextTokens,
    offlineMode,
    telemetryEnabled: false,
    approvedFolderCount,
  };
}

export function readLicenseNotices(paths: RuntimePaths): string {
  const chunks: string[] = [];
  if (fs.existsSync(paths.noticePath)) {
    chunks.push(fs.readFileSync(paths.noticePath, "utf-8").trim());
  }
  if (fs.existsSync(paths.licensePath)) {
    chunks.push(fs.readFileSync(paths.licensePath, "utf-8").trim());
  }
  if (chunks.length > 0) {
    return chunks.join("\n\n" + "=".repeat(72) + "\n\n");
  }
  return [
    "Cocoon — Apache License 2.0",
    "",
    "Cocoon is free, open-source software built on open-source components including:",
    "- llama.cpp b13171 (MIT)",
    "- Nanbeige4.3 / Inkling-2-Mini / Qwen4 GGUF models (Apache-2.0)",
    "- Electron, React, Vite (MIT)",
    "- safe-docx, excel-mcp-server, python-pptx, Tesseract OCR & tessdata_fast (Apache-2.0 / MIT)",
  ].join("\n");
}
