import fs from "node:fs";
import path from "node:path";
import {
  checkMemoryFit, detectHardware, effectiveMinSystemRamGb, lookForCard, resolvePlatformId, selectTierAndVariant,
  type HardwareOverrides, type HardwareProfile,
} from "@cocoon/hardware";
import {
  bytesKept, downloadVariant, failureOf, findVariantInManifest, loadModelManifest, ModelDownloadError, ModelRegistryStore, tuningFor, tuningOn, untuned,
  type DownloadProgress, type InstalledModelFile, type InstalledModelRecord, type ModelFileSpec,
  type ModelVariantSpec, type VersionedModelManifest,
} from "@cocoon/model-manager";
import { LEAST_REPORTED_GB, TIER_IDS, type ModelReadinessStatus, type ModelSetupProgressEvent, type TierId } from "@cocoon/shared";
import { parsePreferredTierEnv } from "./diagnostics.js";

const PROGRESS_THROTTLE_MS = 100;
const GIB = 1024 ** 3;
/** What stays free on the disk once the files are there: a computer with none left stops working well. */
const ROOM_GB = 0.5;

export interface ModelLifecycleOptions {
  dataDir: string;
  modelsDir: string;
  manifestPath: string;
  binDir: string;
  cocoonRoot: string;
  hardwareOverrides?: HardwareOverrides;
  skipHostProbes?: boolean;
}

export interface PrepareLocalModelOptions {
  upgrade?: boolean;
  onProgress?: (ev: ModelSetupProgressEvent) => void;
}

interface ResolvedInstalled {
  present: boolean;
  tier: TierId | null;
  variantId: string | null;
  quantization: string | null;
  record: InstalledModelRecord | null;
}

const isFile = (p: string): boolean => {
  try { return fs.statSync(p).isFile(); } catch { return false; }
};

/** It is the same version when these are the same files. */
const holds = (record: InstalledModelRecord | null, files: readonly ModelFileSpec[]): boolean =>
  record?.files.length === files.length && files.every((f) => record.files.some((one) => one.sha256 === f.sha256));

const filesPresentInDirs = (files: readonly ModelFileSpec[], dirs: readonly string[]): boolean =>
  files.length > 0 && files.every((f) => dirs.some((d) => isFile(path.join(d, f.filename))));

const sizeOf = (variant: ModelVariantSpec): number => variant.files.reduce((sum, f) => sum + f.sizeBytes, 0);

function findEngine(cocoonRoot: string, binDir: string, dataDir: string, platformId: string): string | undefined {
  const envBin = process.env.COCOON_LLAMA_SERVER_BIN?.trim();
  if (envBin && isFile(envBin)) return envBin;
  const binName = process.platform === "win32" ? "llama-server.exe" : "llama-server";
  const usual = [path.join(binDir, binName), path.join(cocoonRoot, "bin", binName), path.join(dataDir, "runtime", "llama-b13755", platformId, binName)].find(isFile);
  if (usual) return usual;
  const devRoot = path.resolve(cocoonRoot, "..", "data", "runtime", "llama-b13755", platformId);
  if (!fs.existsSync(devRoot)) return undefined;
  const queue = [devRoot];
  while (queue.length > 0) {
    const dir = queue.shift()!;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.name === binName && e.isFile()) return full;
      if (e.isDirectory()) queue.push(full);
    }
  }
  return undefined;
}

function makeEvent(
  operation: ModelSetupProgressEvent["operation"], phase: ModelSetupProgressEvent["phase"],
  percent: number, messageEn: string, messageFr: string,
  bytesDownloaded = 0, totalBytes = 0, filename?: string,
): ModelSetupProgressEvent {
  return { operation, phase, bytesDownloaded, totalBytes, percent, messageEn, messageFr, ...(filename ? { filename } : {}) };
}

/**
 * Unified desktop lifecycle service for local model readiness, verified shard downloads
 * with cancellation/progress, precision upgrades, and atomic rollback via `active-models.json`.
 */
export class ModelLifecycleService {
  readonly dataDir: string;
  readonly modelsDir: string;
  readonly managedModelsDir: string;
  readonly manifestPath: string;
  readonly binDir: string;
  readonly cocoonRoot: string;

  private readonly hardwareOverrides?: HardwareOverrides;
  private readonly skipHostProbes?: boolean;
  private readonly registry: ModelRegistryStore;
  private activeAbortController: AbortController | null = null;

  constructor(options: ModelLifecycleOptions) {
    this.dataDir = path.resolve(options.dataDir);
    this.modelsDir = path.resolve(options.modelsDir);
    this.managedModelsDir = path.join(this.dataDir, "models");
    this.manifestPath = path.resolve(options.manifestPath);
    this.binDir = path.resolve(options.binDir);
    this.cocoonRoot = path.resolve(options.cocoonRoot);
    this.hardwareOverrides = options.hardwareOverrides;
    this.skipHostProbes = options.skipHostProbes;
    this.registry = new ModelRegistryStore(this.dataDir);
  }

  private loadManifest(): VersionedModelManifest {
    return loadModelManifest(this.manifestPath);
  }

  private detectHostHardware(): HardwareProfile {
    const probeDir = [this.managedModelsDir, this.modelsDir, this.dataDir].find((d) => fs.existsSync(d)) ?? path.dirname(this.dataDir);
    return detectHardware({ targetDir: probeDir, overrides: this.hardwareOverrides, skipHostProbes: this.skipHostProbes });
  }

  private getModelSearchDirs(): string[] {
    return Array.from(new Set([this.managedModelsDir, this.modelsDir]));
  }

  private resolveInstalledModel(manifest: VersionedModelManifest, recTier: TierId, recVariantId: string): ResolvedInstalled {
    for (const tier of Array.from(new Set<TierId>([recTier, ...TIER_IDS]))) {
      const record = this.registry.getActiveModel(tier);
      if (record && record.files.length > 0 && untuned(record).files.every((f) => isFile(f.path))) {
        return { present: true, tier: record.tier, variantId: record.variantId, quantization: record.quantization, record };
      }
    }
    const dirs = this.getModelSearchDirs();
    const recVariant = findVariantInManifest(manifest, recTier, recVariantId);
    const ordered = [recVariant, ...[...manifest.tiers[recTier].variants].sort((a, b) => b.precisionRank - a.precisionRank)];
    for (const variant of ordered) {
      if (filesPresentInDirs(untuned(variant).files, dirs)) {
        return { present: true, tier: recTier, variantId: variant.id, quantization: variant.quantization, record: null };
      }
    }
    return { present: false, tier: null, variantId: null, quantization: null, record: null };
  }

  /** What the model learned for Cocoon: the file that is used, and the one of the manifest. The start of the engine finds the same one. */
  private trainingOf(manifest: VersionedModelManifest, { tier, variantId, record }: ResolvedInstalled): { used?: { sha256: string }; known?: ModelFileSpec } {
    const variant = tier ? manifest.tiers[tier].variants.find((v) => v.id === variantId) : undefined;
    const known = variant && tuningFor(variant);
    const there = known && filesPresentInDirs([known], this.getModelSearchDirs()) ? known : undefined;
    return { used: record ? tuningOn(record.files) : there, known };
  }

  private findUpgradeCandidate(hardware: HardwareProfile, manifest: VersionedModelManifest, installed: ResolvedInstalled): ModelVariantSpec | null {
    if (!installed.tier) return null;
    const tierEntry = manifest.tiers[installed.tier];
    const current = tierEntry.variants.find((v) => v.id === installed.variantId);
    if (!current) return null;
    const { used, known } = this.trainingOf(manifest, installed);
    if (known && used?.sha256 !== known.sha256 && this.hasRoom(hardware, { ...current, files: [known] })) return current;
    const dirs = this.getModelSearchDirs();
    // More precise and without its training is not better.
    const higher = tierEntry.variants
      .filter((v) => v.precisionRank > current.precisionRank && (!used || tuningFor(v)))
      .sort((a, b) => b.precisionRank - a.precisionRank);
    return higher.find((c) =>
      checkMemoryFit(hardware, c, { alreadyInstalledOnDisk: true }).fits
      && (filesPresentInDirs(c.files, dirs) || this.hasRoom(hardware, c)),
    ) ?? null;
  }

  /** What is still to come fits on the disk. A disk that could not be read says 0: it is tried, not called full. */
  private hasRoom({ storage: { freeDiskGb } }: HardwareProfile, variant: ModelVariantSpec): boolean {
    const left = sizeOf(variant) - bytesKept(variant, this.managedModelsDir, [this.modelsDir]);
    return left <= 0 || freeDiskGb === 0 || freeDiskGb * GIB >= left + ROOM_GB * GIB;
  }

  private engine(): string | undefined {
    return findEngine(this.cocoonRoot, this.binDir, this.dataDir, resolvePlatformId(process.platform, process.arch));
  }

  /** Whether a graphics card of this PC can help. The engine is asked, and answers in its own time. */
  async lookForCard(): Promise<boolean> {
    const engine = this.engine();
    return engine !== undefined && (await lookForCard(engine)).available;
  }

  getStatus(): ModelReadinessStatus {
    const hardware = this.detectHostHardware();
    const runtimePresent = this.engine() !== undefined;
    const chip = {
      ...(hardware.gpu.available ? {} : { slow: true as const }),
      ...(hardware.platformId === "macos-x64" ? { otherChip: true as const } : {}),
    };

    let manifest: VersionedModelManifest;
    try {
      manifest = this.loadManifest();
    } catch {
      return {
        ready: false, recommendedTier: "medium", recommendedVariantId: "gsq_rco_q2_k_xl",
        activeTier: null, activeVariantId: null, activeQuantization: null,
        installedModelPresent: false, runtimePresent,
        canUpgradePrecision: false, upgradeTargetQuantization: null, canRollback: false, rollbackCount: 0,
        warningsEn: ["Local assistant setup information could not be read on this computer."],
        warningsFr: ["Les informations de configuration de l'assistant local sont illisibles sur cet ordinateur."],
        freeDiskGb: hardware.storage.freeDiskGb, totalRamGb: hardware.totalRamGb,
        keptBytes: 0, ...chip,
      };
    }

    const rec = selectTierAndVariant(hardware, manifest, parsePreferredTierEnv(), { alreadyInstalledOnDisk: true });
    const recVariant = findVariantInManifest(manifest, rec.tier, rec.variantId);
    const installed = this.resolveInstalledModel(manifest, rec.tier, rec.variantId);
    const effectiveTier = installed.tier ?? rec.tier;
    const upgradeTarget = installed.present ? this.findUpgradeCandidate(hardware, manifest, installed) : null;
    const training = this.trainingOf(manifest, installed);
    const rollbackCount = this.registry.getRollbackStack(effectiveTier).length;

    const warningsEn: string[] = [];
    const warningsFr: string[] = [];
    if ((!installed.present && !this.hasRoom(hardware, recVariant)) || hardware.storage.freeDiskGb < 2) {
      warningsEn.push(`Low available storage (${hardware.storage.freeDiskGb.toFixed(1)} GB free). Free up space before setting up the local assistant.`);
      warningsFr.push(`Espace de stockage faible (${hardware.storage.freeDiskGb.toFixed(1)} Go disponibles). Libérez de l'espace avant de configurer l'assistant local.`);
    }

    // The engine refuses a computer with too little memory. A full disk is a warning only: it can change while Cocoon is open.
    const active = installed.tier && manifest.tiers[installed.tier].variants.find((v) => v.id === installed.variantId);
    const starts = !active || hardware.totalRamGb >= effectiveMinSystemRamGb(active.minSystemRamGb);

    if (!installed.present) {
      warningsEn.push("Local assistant files are not installed yet. Set up the local assistant to work offline on this computer.");
      warningsFr.push("Les fichiers de l'assistant local ne sont pas encore installés. Configurez l'assistant local pour travailler hors ligne sur cet ordinateur.");
    } else if (!runtimePresent) {
      warningsEn.push("The local engine is not installed yet on this computer. Run the Cocoon installer to finish setup.");
      warningsFr.push("Le moteur local n'est pas encore installé sur cet ordinateur. Lancez le programme d'installation Cocoon pour terminer la configuration.");
    }

    return {
      ready: installed.present && runtimePresent && starts,
      recommendedTier: rec.tier, recommendedVariantId: rec.variantId,
      activeTier: installed.tier, activeVariantId: installed.variantId, activeQuantization: installed.quantization,
      installedModelPresent: installed.present, runtimePresent,
      canUpgradePrecision: upgradeTarget !== null, upgradeTargetQuantization: upgradeTarget?.quantization ?? null,
      canRollback: rollbackCount > 0, rollbackCount, warningsEn, warningsFr,
      freeDiskGb: hardware.storage.freeDiskGb, totalRamGb: hardware.totalRamGb,
      keptBytes: bytesKept(recVariant, this.managedModelsDir, [this.modelsDir]),
      ...chip,
      ...(training.used ? { training: "on" as const } : training.known ? { training: "off" as const } : {}),
    };
  }

  cancelPrepare(): void {
    this.activeAbortController?.abort();
  }

  async prepareLocalModel(options: PrepareLocalModelOptions = {}): Promise<ModelReadinessStatus> {
    if (this.activeAbortController) {
      throw new Error("A local assistant setup operation is already in progress.");
    }
    let op: ModelSetupProgressEvent["operation"] = options.upgrade ? "upgrade" : "install";
    const controller = new AbortController();
    this.activeAbortController = controller;

    let lastDlMs = 0;
    const emit = (ev: ModelSetupProgressEvent, force = false): void => {
      if (!options.onProgress) return;
      if (!force && ev.phase === "downloading") {
        const now = Date.now();
        if (lastDlMs > 0 && now - lastDlMs < PROGRESS_THROTTLE_MS) return;
        lastDlMs = now;
      }
      options.onProgress(ev);
    };

    try {
      emit(makeEvent(op, "checking", 0, "Checking your computer...", "Vérification de votre ordinateur..."), true);
      const manifest = this.loadManifest();
      const hardware = this.detectHostHardware();
      if (hardware.platformId === "macos-x64") throw new ModelDownloadError("Cocoon needs a Mac with an Apple chip.");
      if (hardware.totalRamGb < LEAST_REPORTED_GB) throw new ModelDownloadError("This computer does not have enough memory for the assistant.");
      const rec = selectTierAndVariant(hardware, manifest, parsePreferredTierEnv(), { alreadyInstalledOnDisk: true });

      let targetTier: TierId = rec.tier;
      let targetVariant: ModelVariantSpec = findVariantInManifest(manifest, rec.tier, rec.variantId);
      const installed = this.resolveInstalledModel(manifest, rec.tier, rec.variantId);
      if (options.upgrade) {
        const cand = this.findUpgradeCandidate(hardware, manifest, installed);
        if (!cand) {
          emit(makeEvent(op, "done", 100, "Local assistant is already at the best precision for this computer.", "L'assistant local utilise déjà la meilleure précision pour cet ordinateur."), true);
          return this.getStatus();
        }
        targetTier = installed.tier ?? rec.tier;
        targetVariant = cand;
      }

      const tierEntry = manifest.tiers[targetTier];
      // The model as its maker published it comes first and works by itself: it is also the way back. Then what it learned for Cocoon.
      const plain = untuned(targetVariant);
      const tuning = tuningFor(targetVariant);
      const steps = [
        ...(options.upgrade && holds(this.registry.getActiveModel(targetTier), plain.files) ? [] : [{ version: plain, files: plain.files }]),
        ...(tuning ? [{ version: targetVariant, files: [tuning] }] : []),
      ];
      const toCome = { ...targetVariant, files: steps.flatMap((step) => step.files) };
      if (!this.hasRoom(hardware, toCome)) throw new ModelDownloadError("Not enough free space on the disk.", undefined, "space");
      const totalBytes = sizeOf(toCome);
      const fileBytes = new Map<string, number>();

      const onShardProgress = (p: DownloadProgress): void => {
        fileBytes.set(p.filename, p.bytesDownloaded);
        const agg = Array.from(fileBytes.values()).reduce((a, b) => a + b, 0);
        const pct = totalBytes > 0 ? Math.min(99, Math.round((agg / totalBytes) * 100)) : p.percent;
        if (p.phase === "verifying") {
          emit(makeEvent(op, "verifying", Math.max(pct, 95), "Verifying downloaded files...", "Vérification des fichiers téléchargés...", agg, totalBytes, p.filename), true);
        } else if (p.phase === "downloading") {
          emit(makeEvent(op, "downloading", pct, "Downloading local assistant files...", "Téléchargement des fichiers de l'assistant local...", agg, totalBytes, p.filename));
        }
      };

      // With a training in use, nothing changes before all has arrived: a download that stops leaves what worked.
      const inUse = Boolean(this.trainingOf(manifest, installed).used);
      const waiting: Array<{ version: ModelVariantSpec; arrived: InstalledModelFile[] }> = [];
      for (const { version, files } of steps) {
        if (version !== plain) op = "upgrade";
        waiting.push({ version, arrived: await downloadVariant({ ...version, files }, this.managedModelsDir, { signal: controller.signal, onProgress: onShardProgress, alsoIn: [this.modelsDir] }) });
        if (controller.signal.aborted) throw new Error("Download aborted.");
        if (inUse && waiting.length < steps.length) continue;

        emit(makeEvent(op, "activating", 99, "Finishing local assistant setup...", "Finalisation de la configuration de l'assistant local...", totalBytes, totalBytes), true);
        for (const { version: next, arrived } of waiting.splice(0)) {
          const before = next === plain ? [] : this.registry.getActiveModel(targetTier)?.files ?? [];
          await this.registry.activateVariant(targetTier, next, [...before, ...arrived], manifest.manifestVersion, {
            modelFamily: tierEntry.modelFamily, baseModel: tierEntry.baseModel, adapterId: tierEntry.adapterId, license: tierEntry.license,
          });
        }
      }
      emit(makeEvent(op, "done", 100, "Local assistant is ready.", "L'assistant local est prêt.", totalBytes, totalBytes), true);
      return this.getStatus();
    } catch (err) {
      // Only the person cancels: a connection that breaks also says « aborted ».
      if (controller.signal.aborted) {
        emit(makeEvent(op, "cancelled", 0, "Setup cancelled.", "Configuration annulée."), true);
        return this.getStatus();
      }
      const detail = err instanceof Error ? err.message : String(err);
      emit({ ...makeEvent(op, "error", 0, `Local assistant setup could not complete: ${detail}`, `La configuration de l'assistant local n'a pas pu se terminer : ${detail}`), why: failureOf(err) }, true);
      throw err;
    } finally {
      this.activeAbortController = null;
    }
  }

  async rollbackLocalModel(onProgress?: (ev: ModelSetupProgressEvent) => void): Promise<ModelReadinessStatus> {
    const emit = (ev: ModelSetupProgressEvent): void => { onProgress?.(ev); };
    try {
      emit(makeEvent("rollback", "checking", 10, "Checking previous local version...", "Vérification de la version locale précédente..."));
      const current = this.getStatus();
      const tiers = Array.from(new Set<TierId>([...(current.activeTier ? [current.activeTier] : []), current.recommendedTier, ...TIER_IDS]));
      const targetTier = tiers.find((t) => this.registry.getRollbackStack(t).length > 0);
      if (!targetTier) throw new Error("No previous local version is available to restore.");

      emit(makeEvent("rollback", "verifying", 55, "Verifying previous local files...", "Vérification des fichiers locaux précédents..."));
      await this.registry.rollbackTier(targetTier);
      emit(makeEvent("rollback", "done", 100, "Previous local version restored.", "Version locale précédente rétablie."));
      return this.getStatus();
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      emit({ ...makeEvent("rollback", "error", 0, `Could not restore previous local version: ${detail}`, `Impossible de rétablir la version locale précédente : ${detail}`), why: "other" });
      throw err;
    }
  }
}
