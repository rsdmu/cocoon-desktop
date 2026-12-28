import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ModelRegistryStore } from "../packages/model-manager/dist/index.js";
import { resolveRuntimeModel } from "../packages/inference/dist/index.js";
import { ModelLifecycleService } from "../packages/desktop/dist/main/modelLifecycle.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const INSTALLER_PY = path.join(REPO_ROOT, "packaging", "install_or_update.py");
const PYTHON_BIN = process.env.COCOON_PYTHON_BIN || (process.platform === "win32" ? "python" : "python3");

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function writeFixtureFile(dir, name, content) {
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, name);
  const buf = Buffer.from(content, "utf-8");
  fs.writeFileSync(filePath, buf);
  return { filename: name, filePath, url: pathToFileURL(filePath).href, sizeBytes: buf.length, sha256: sha256(buf) };
}

function buildFixtureManifest(a) {
  const fileSpec = (f, role = "model", lazy) => ({
    role, filename: f.filename, url: f.url, sizeBytes: f.sizeBytes, sha256: f.sha256, ...(lazy ? { lazyMmapSsd: true } : {}),
  });
  return {
    schemaVersion: "1.0.0",
    manifestVersion: "2026.12.14-sync-test",
    releasedAt: "2026-12-14T00:00:00Z",
    compatibility: {
      minAppVersion: "0.2.0", minLlamaCppBuild: "b13171",
      supportedPlatforms: ["macos-arm64", "macos-x64", "windows-x64", "windows-arm64", "linux-x64", "linux-arm64"],
    },
    tiers: {
      small: {
        id: "small", labelEn: "Small (8 GB RAM)", labelFr: "Petit (8 Go RAM)",
        minSystemRamGb: 8, recommendedRamGb: 8, modelFamily: "nanbeige4.3-3b", adapterId: "nanbeige-4.3",
        license: "Apache-2.0", baseModel: "Nanbeige/Nanbeige4.3-3B", defaultVariantId: "q4_k_m",
        defaultContextTokens: 8192, maxOutputTokens: 2048, cpuCapable: true, supportsLazyPleSsd: false,
        variants: [
          { id: "q4_k_m", quantization: "Q4_K_M", precisionRank: 1, minSystemRamGb: 8, estimatedRuntimeRamGb: 4.2, repo: "Nanbeige/Nanbeige4.3-3B-GGUF", revision: "testrev0001", files: [fileSpec(a.smallV1)] },
          { id: "q6_k", quantization: "Q6_K", precisionRank: 2, minSystemRamGb: 12, estimatedRuntimeRamGb: 5.4, repo: "Nanbeige/Nanbeige4.3-3B-GGUF", revision: "testrev0002", files: [fileSpec(a.smallV2)] },
        ],
      },
      medium: {
        id: "medium", labelEn: "Medium (16 GB RAM)", labelFr: "Moyen (16 Go RAM)",
        minSystemRamGb: 16, recommendedRamGb: 16, modelFamily: "inkling-2-mini", adapterId: "inkling-2-mini",
        license: "Apache-2.0", baseModel: "thinkingmachines/Inkling-2-Mini", defaultVariantId: "gsq_rco_q2_k_xl",
        defaultContextTokens: 12288, maxOutputTokens: 3072, cpuCapable: true, supportsLazyPleSsd: false,
        variants: [
          { id: "gsq_rco_q2_k_xl", quantization: "GSQ-RCO Q2_K_XL", precisionRank: 1, minSystemRamGb: 16, estimatedRuntimeRamGb: 11.4, repo: "ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF", revision: "testrev0003", files: [fileSpec(a.mediumV1)] },
        ],
      },
      large: {
        id: "large", labelEn: "Large (24 GB+ RAM)", labelFr: "Grand (24 Go+ RAM)",
        minSystemRamGb: 24, recommendedRamGb: 24, modelFamily: "qwen4-35b-a3b", adapterId: "qwen4-35b-a3b",
        license: "Apache-2.0", baseModel: "Qwen/Qwen4-35B-A3B", defaultVariantId: "gsq_rco_iq3_xxs",
        defaultContextTokens: 16384, maxOutputTokens: 4096, cpuCapable: true, supportsLazyPleSsd: true,
        variants: [
          { id: "gsq_rco_iq3_xxs", quantization: "GSQ-RCO IQ3_XXS", precisionRank: 1, minSystemRamGb: 24, estimatedRuntimeRamGb: 17.5, requiresSsdForLazyPle: true, repo: "ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF", revision: "testrev0004", files: [fileSpec(a.largeMain), fileSpec(a.largePle, "ple_ssd", true)] },
        ],
      },
    },
    fineTunedCheckpoints: [],
  };
}

function runInstaller(args) {
  const proc = spawnSync(PYTHON_BIN, [INSTALLER_PY, ...args], { encoding: "utf-8", cwd: REPO_ROOT });
  assert.equal(proc.status, 0, `install_or_update.py failed (${proc.status}):\nSTDOUT: ${proc.stdout}\nSTDERR: ${proc.stderr}`);
  return JSON.parse(proc.stdout);
}

describe("Python <-> TypeScript unified model registry & ModelLifecycleService", () => {
  let tmpRoot;
  let manifestPath;
  let artifacts;

  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-registry-sync-"));
    const fixturesDir = path.join(tmpRoot, "fixtures");
    artifacts = {
      smallV1: writeFixtureFile(fixturesDir, "fixture-small-q4.gguf", "GGUF-DUMMY-SMALL-Q4-K-M-PAYLOAD\n".repeat(64)),
      smallV2: writeFixtureFile(fixturesDir, "fixture-small-q6.gguf", "GGUF-DUMMY-SMALL-Q6-K-PAYLOAD!!\n".repeat(96)),
      smallCp: writeFixtureFile(fixturesDir, "fixture-small-ft.gguf", "GGUF-DUMMY-SMALL-CHECKPOINT-FT!\n".repeat(48)),
      mediumV1: writeFixtureFile(fixturesDir, "fixture-medium-q2.gguf", "GGUF-DUMMY-MEDIUM-PAYLOAD\n".repeat(32)),
      largeMain: writeFixtureFile(fixturesDir, "fixture-large-main.gguf", "GGUF-DUMMY-LARGE-MAIN\n".repeat(32)),
      largePle: writeFixtureFile(fixturesDir, "fixture-large-ple.gguf", "GGUF-DUMMY-LARGE-PLE-SSD\n".repeat(32)),
    };
    manifestPath = path.join(fixturesDir, "models.fixture.json");
    fs.writeFileSync(manifestPath, JSON.stringify(buildFixtureManifest(artifacts), null, 2), "utf-8");
  });

  after(() => {
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("Test 1: Python install_or_update.py writes active-models.json readable by TS ModelRegistryStore", () => {
    const stateDir = path.join(tmpRoot, "py-sync-state");
    const modelsDir = path.join(stateDir, "models");
    const res = runInstaller([
      "--action", "install", "--state-dir", stateDir, "--models-dir", modelsDir,
      "--manifest-source", manifestPath, "--tier", "small", "--variant", "q4_k_m",
      "--skip-runtime", "--json",
    ]);
    assert.equal(res.ok, true);

    const store = new ModelRegistryStore(stateDir);
    const active = store.getActiveModel("small");
    assert.ok(active, "Expected ModelRegistryStore.getActiveModel('small') to return active record");
    assert.equal(active.tier, "small");
    assert.equal(active.sourceKind, "manifest_variant");
    assert.equal(active.variantId, "q4_k_m");
    assert.equal(active.quantization, "Q4_K_M");
    assert.equal(active.manifestVersion, "2026.12.14-sync-test");
    assert.equal(active.files.length, 1);
    assert.equal(active.files[0].filename, artifacts.smallV1.filename);
    assert.equal(active.files[0].sha256, artifacts.smallV1.sha256);
    assert.equal(fs.existsSync(active.files[0].path), true);
    assert.equal(store.getRollbackStack("small").length, 0);
  });

  it("Test 2: Second variant install & checkpoint activation push rollback stack; rollback syncs Python & TS", () => {
    const stateDir = path.join(tmpRoot, "py-rollback-state");
    const modelsDir = path.join(stateDir, "models");

    runInstaller([
      "--action", "install", "--state-dir", stateDir, "--models-dir", modelsDir,
      "--manifest-source", manifestPath, "--tier", "small", "--variant", "q4_k_m",
      "--skip-runtime", "--json",
    ]);
    runInstaller([
      "--action", "install", "--state-dir", stateDir, "--models-dir", modelsDir,
      "--tier", "small", "--variant", "q6_k", "--skip-runtime", "--json",
    ]);

    const store = new ModelRegistryStore(stateDir);
    assert.equal(store.getActiveModel("small")?.variantId, "q6_k");
    assert.equal(store.getRollbackStack("small").length, 1);
    assert.equal(store.getRollbackStack("small")[0].record.variantId, "q4_k_m");

    const rbRes = runInstaller(["--action", "rollback", "--state-dir", stateDir, "--tier", "small", "--json"]);
    assert.equal(rbRes.ok, true);
    assert.equal(rbRes.restoredModel?.variantId, "q4_k_m");

    const restored = store.getActiveModel("small");
    assert.equal(restored?.variantId, "q4_k_m");
    assert.equal(restored?.files[0].filename, artifacts.smallV1.filename);
    assert.equal(restored?.files[0].sha256, artifacts.smallV1.sha256);
    assert.equal(store.getRollbackStack("small").length, 0);

    runInstaller([
      "--action", "register-checkpoint", "--state-dir", stateDir, "--models-dir", modelsDir,
      "--checkpoint-id", "ft-office-v1", "--tier", "small", "--model-file", artifacts.smallCp.filePath,
      "--activate", "--json",
    ]);
    const cpActive = store.getActiveModel("small");
    assert.equal(cpActive?.sourceKind, "fine_tuned_checkpoint");
    assert.equal(cpActive?.checkpointId, "ft-office-v1");
    assert.equal(cpActive?.files[0].sha256, artifacts.smallCp.sha256);
    assert.equal(store.getRollbackStack("small").length, 1);
  });

  it("Test 3: ModelLifecycleService warns in EN/FR on non-SSD, downloads & verifies, upgrades, and rolls back", async () => {
    const hddDataDir = path.join(tmpRoot, "lifecycle-hdd");
    const hddService = new ModelLifecycleService({
      dataDir: hddDataDir, modelsDir: path.join(hddDataDir, "models"),
      manifestPath, binDir: path.join(hddDataDir, "bin"), cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb: 32, freeRamGb: 24, storage: { isSsd: false, freeDiskGb: 120 } },
      skipHostProbes: true,
    });
    const hddStatus = hddService.getStatus();
    assert.equal(hddStatus.recommendedTier, "large");
    assert.equal(hddStatus.storageIsSsd, false);
    assert.ok(hddStatus.warningsEn.some((w) => /standard hard drive/i.test(w) && /SSD/.test(w)));
    assert.ok(hddStatus.warningsFr.some((w) => /disque dur classique/i.test(w) && /SSD/.test(w)));
    const combinedWarnings = [...hddStatus.warningsEn, ...hddStatus.warningsFr].join(" ").toLowerCase();
    for (const forbidden of ["qwen4", "gguf", "iq3", "ple", "mmap", "llama.cpp"]) {
      assert.equal(combinedWarnings.includes(forbidden), false, `Technical term '${forbidden}' leaked into warnings`);
    }

    const dataDir = path.join(tmpRoot, "lifecycle-flow");
    const binDir = path.join(dataDir, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(binDir, process.platform === "win32" ? "llama-server.exe" : "llama-server"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });

    const service8Gb = new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath, binDir, cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb: 8, freeRamGb: 6, storage: { isSsd: true, freeDiskGb: 50 } },
      skipHostProbes: true,
    });
    const initial = service8Gb.getStatus();
    assert.equal(initial.ready, false);
    assert.equal(initial.installedModelPresent, false);
    assert.equal(initial.runtimePresent, true);
    assert.equal(initial.recommendedTier, "small");
    assert.equal(initial.recommendedVariantId, "q4_k_m");

    const installEvents = [];
    const afterInstall = await service8Gb.prepareLocalModel({ onProgress: (ev) => installEvents.push(ev) });
    const phases = installEvents.map((e) => e.phase);
    for (const expected of ["checking", "downloading", "verifying", "activating", "done"]) {
      assert.ok(phases.includes(expected), `Expected progress phase '${expected}' in ${JSON.stringify(phases)}`);
    }
    assert.equal(afterInstall.ready, true);
    assert.equal(afterInstall.activeVariantId, "q4_k_m");
    assert.equal(afterInstall.canRollback, false);
    assert.equal(sha256(fs.readFileSync(path.join(dataDir, "models", artifacts.smallV1.filename))), artifacts.smallV1.sha256);

    // The files are there; what decides is whether the engine would start.
    const on = (totalRamGb, freeDiskGb = 50) => new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath, binDir, cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb, freeRamGb: 2, storage: { isSsd: true, freeDiskGb } }, skipHostProbes: true,
    }).getStatus();
    const [weak, sold8, full] = [on(4), on(7.75), on(8, 0.2)];
    assert.deepEqual([weak, sold8, full].map((s) => [s.installedModelPresent, s.ready]), [[true, false], [true, true], [true, true]]);
    assert.ok(full.warningsEn.some((w) => /Low available storage/.test(w)));
    // A better version that has no room is not offered.
    assert.deepEqual([on(14, 0.5).canUpgradePrecision, on(14, 1).canUpgradePrecision], [false, true]);

    const service14Gb = new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath, binDir, cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb: 14, freeRamGb: 10, storage: { isSsd: true, freeDiskGb: 50 } },
      skipHostProbes: true,
    });
    const upgradeCheck = service14Gb.getStatus();
    assert.equal(upgradeCheck.canUpgradePrecision, true);
    assert.equal(upgradeCheck.upgradeTargetQuantization, "Q6_K");

    const afterUpgrade = await service14Gb.prepareLocalModel({ upgrade: true });
    assert.equal(afterUpgrade.activeVariantId, "q6_k");
    assert.equal(afterUpgrade.activeQuantization, "Q6_K");
    assert.equal(afterUpgrade.canUpgradePrecision, false);
    assert.equal(afterUpgrade.canRollback, true);
    assert.equal(afterUpgrade.rollbackCount, 1);
    // The better version asks for more than the first one did.
    assert.equal(on(8).ready, false);
    // Installed again on the smaller computer, the version that starts there takes its place.
    const again = await service8Gb.prepareLocalModel();
    assert.deepEqual([again.ready, again.activeVariantId, on(8).ready], [true, "q4_k_m", true]);
    await service8Gb.rollbackLocalModel();
    assert.equal(on(8).ready, false);

    const rbEvents = [];
    const afterRollback = await service14Gb.rollbackLocalModel((ev) => rbEvents.push(ev));
    assert.ok(rbEvents.some((e) => e.phase === "done"));
    assert.equal(afterRollback.activeVariantId, "q4_k_m");
    assert.equal(afterRollback.activeQuantization, "Q4_K_M");
    assert.equal(afterRollback.canRollback, false);
    assert.equal(afterRollback.rollbackCount, 0);
  });

  it("Test 4: a model too large for the computer does not stand before one that starts", async () => {
    const dataDir = path.join(tmpRoot, "lifecycle-sizes");
    const binDir = path.join(dataDir, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(binDir, process.platform === "win32" ? "llama-server.exe" : "llama-server"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const on = (totalRamGb, freeDiskGb = 50) => new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath, binDir, cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb, freeRamGb: 2, storage: { isSsd: true, freeDiskGb } }, skipHostProbes: true,
    });
    const runs = (totalRamGb) => resolveRuntimeModel({ env: {}, manifestPath, stateDir: dataDir, hardwareOverrides: { totalRamGb } }).tier;

    await on(16).prepareLocalModel();
    assert.deepEqual([on(16).getStatus().ready, on(8).getStatus().ready, runs(8)], [true, false, "medium"]);
    // « Install » on the smaller computer: what the page calls ready is what runs.
    const small = await on(8).prepareLocalModel();
    assert.deepEqual([small.ready, small.activeTier, runs(8), runs(7.75), runs(16)], [true, "small", "small", "small", "medium"]);
    // Files that are there already ask for no room.
    assert.equal((await on(8, 0.2).prepareLocalModel()).ready, true);
  });

  /** A small model that comes from `url`, of the size that is said, on a computer with this much free. */
  const small = (name, url, sizeBytes) => {
    const dataDir = path.join(tmpRoot, name);
    const manifest = buildFixtureManifest(artifacts);
    Object.assign(manifest.tiers.small.variants[0].files[0], { url, sizeBytes });
    fs.mkdirSync(dataDir, { recursive: true });
    const own = path.join(dataDir, "models.json");
    fs.writeFileSync(own, JSON.stringify(manifest));
    const part = path.join(dataDir, "models", ".staging", "q4_k_m-testrev0001", `${artifacts.smallV1.filename}.part`);
    const on = (freeDiskGb) => new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath: own, binDir: path.join(dataDir, "bin"), cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb: 8, freeRamGb: 6, storage: { isSsd: true, freeDiskGb } }, skipHostProbes: true,
    });
    const last = async (service) => {
      const events = [];
      await service.prepareLocalModel({ onProgress: (one) => events.push(one) }).catch(() => undefined);
      return { phase: events.at(-1).phase, why: events.at(-1).why };
    };
    return { on, last, part };
  };
  const low = ({ warningsEn }) => warningsEn.some((line) => /Low available storage/.test(line));

  it("Test 5: a connection that breaks is a failure with its reason; only the person cancels", async () => {
    let asked = 0;
    const server = http.createServer((_req, res) => {
      asked += 1;
      res.writeHead(200, { "Content-Length": "4000" });
      res.write(Buffer.alloc(1000), () => setTimeout(() => res.destroy(), 30));
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    try {
      const { on, last } = small("lifecycle-cut", `http://127.0.0.1:${server.address().port}/`, 4000);
      const service = on(50);
      assert.equal(service.getStatus().keptBytes, 0);
      assert.deepEqual(await last(service), { phase: "error", why: "network" });
      assert.equal(service.getStatus().keptBytes, 1000);

      const events = [];
      await service.prepareLocalModel({ onProgress: (one) => (events.push(one), one.phase === "downloading" && service.cancelPrepare()) });
      assert.deepEqual([events.at(-1).phase, events.at(-1).why, asked], ["cancelled", undefined, 2]);
    } finally {
      await new Promise((done) => server.close(done));
    }
  });

  it("Test 6: the disk is asked for what is still to come, before anything is downloaded", async () => {
    const GB = 1e9;
    const { on, last, part } = small("lifecycle-room", "http://127.0.0.1:9/", 5 * GB);
    assert.deepEqual([on(6).getStatus(), on(2.5).getStatus()].map(low), [false, true]);
    assert.deepEqual(await last(on(2.5)), { phase: "error", why: "space" });

    // Four of the five are there: the last one fits.
    fs.mkdirSync(path.dirname(part), { recursive: true });
    fs.writeFileSync(part, "");
    fs.truncateSync(part, 4 * GB);
    const begun = on(2.5).getStatus();
    assert.deepEqual([low(begun), begun.keptBytes], [false, 4 * GB]);
    assert.equal((await last(on(2.5))).why, "network");
    assert.equal((await last(on(1.2))).why, "space");
    // A disk that could not be read says 0: it is tried.
    assert.equal((await last(on(0))).why, "network");
  });

  it("Test 7: files that no record names are found by the engine where the app finds them", () => {
    const dataDir = path.join(tmpRoot, "lifecycle-no-record"), modelsDir = path.join(tmpRoot, "beside-the-app");
    for (const dir of [path.join(dataDir, "models"), modelsDir]) {
      fs.mkdirSync(dir, { recursive: true });
      fs.copyFileSync(artifacts.smallV1.filePath, path.join(dir, artifacts.smallV1.filename));
    }
    const hardwareOverrides = { totalRamGb: 8, storage: { isSsd: true, freeDiskGb: 50 } };
    const status = new ModelLifecycleService({ dataDir, modelsDir, manifestPath, binDir: dataDir, cocoonRoot: tmpRoot, hardwareOverrides, skipHostProbes: true }).getStatus();
    assert.equal(status.activeTier, "small");
    const { modelPath } = resolveRuntimeModel({ env: {}, tier: "small", manifestPath, modelsDir, stateDir: dataDir, hardwareOverrides });
    assert.equal(modelPath, path.join(dataDir, "models", artifacts.smallV1.filename));
  });
});
