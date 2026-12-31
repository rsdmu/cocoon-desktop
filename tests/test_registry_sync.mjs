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
const COMMAND = path.join(REPO_ROOT, "scripts", "model.mjs");

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

function writeFixtureFile(dir, name, content) {
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, name);
  const buf = Buffer.from(content, "utf-8");
  fs.writeFileSync(filePath, buf);
  return { filename: name, filePath, url: pathToFileURL(filePath).href, sizeBytes: buf.length, sha256: sha256(buf) };
}

function buildFixtureManifest(a) {
  const fileSpec = (f) => ({ role: "model", filename: f.filename, url: f.url, sizeBytes: f.sizeBytes, sha256: f.sha256 });
  return {
    schemaVersion: "1.0.0",
    manifestVersion: "2026.12.14-sync-test",
    releasedAt: "2026-12-14T00:00:00Z",
    compatibility: {
      minAppVersion: "0.2.0", minLlamaCppBuild: "b13755",
      supportedPlatforms: ["macos-arm64", "windows-x64", "windows-arm64", "linux-x64", "linux-arm64"],
    },
    tiers: {
      small: {
        id: "small", labelEn: "Cocoon Leaf", labelFr: "Cocoon Leaf",
        minSystemRamGb: 12, recommendedRamGb: 12, modelFamily: "gemma-4-e4b", adapterId: "gemma-4-e4b",
        license: "Apache-2.0", baseModel: "google/gemma-4-E4B-it", defaultVariantId: "qat_q4_0",
        defaultContextTokens: 8192, maxOutputTokens: 2048, cpuCapable: true,
        variants: [{ id: "qat_q4_0", quantization: "QAT Q4_0", precisionRank: 1, minSystemRamGb: 12, estimatedRuntimeRamGb: 7.3, repo: "xbill9/gemma-4-E4B-it-qat-q4_0-exact-gguf", revision: "testrev0005", files: [fileSpec(a.leaf)] }],
      },
      medium: {
        id: "medium", labelEn: "Cocoon Silk", labelFr: "Cocoon Silk",
        minSystemRamGb: 16, recommendedRamGb: 16, modelFamily: "inkling-2-mini", adapterId: "inkling-2-mini",
        license: "Apache-2.0", baseModel: "thinkingmachines/Inkling-2-Mini", defaultVariantId: "gsq_rco_q2_k_xl",
        defaultContextTokens: 12288, maxOutputTokens: 3072, cpuCapable: true,
        variants: [
          { id: "gsq_rco_q2_k_xl", quantization: "GSQ-RCO Q2_K_XL", precisionRank: 1, minSystemRamGb: 16, estimatedRuntimeRamGb: 11.4, repo: "ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF", revision: "testrev0003", files: [fileSpec(a.plain)] },
          { id: "gsq_rco_q4_k_m", quantization: "GSQ-RCO Q4_K_M", precisionRank: 2, minSystemRamGb: 20, estimatedRuntimeRamGb: 14.4, repo: "ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF", revision: "testrev0002", files: [fileSpec(a.finer)] },
        ],
      },
      large: {
        id: "large", labelEn: "Cocoon Wing", labelFr: "Cocoon Wing",
        minSystemRamGb: 24, recommendedRamGb: 24, modelFamily: "muse-glimmer-1.5", adapterId: "muse-glimmer-1.5",
        license: "Apache-2.0", baseModel: "meta-models/Muse-Glimmer-1.5-30B", defaultVariantId: "gsq_rco_iq3_xxs",
        defaultContextTokens: 16384, maxOutputTokens: 4096, cpuCapable: true,
        variants: [
          { id: "gsq_rco_iq3_xxs", quantization: "GSQ-RCO IQ3_XXS", precisionRank: 1, minSystemRamGb: 24, estimatedRuntimeRamGb: 17.5, repo: "ISTA-DASLab/Muse-Glimmer-1.5-30B-GSQ-RCO-GGUF", revision: "testrev0004", files: [fileSpec(a.large)] },
        ],
      },
    },
  };
}

describe("The models of a computer: installed, bettered, put back", () => {
  let tmpRoot;
  let manifestPath;
  let artifacts;

  before(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-registry-sync-"));
    const fixturesDir = path.join(tmpRoot, "fixtures");
    artifacts = {
      plain: writeFixtureFile(fixturesDir, "Inkling-plain.gguf", "GGUF-DUMMY-PLAIN-PAYLOAD\n".repeat(64)),
      finer: writeFixtureFile(fixturesDir, "Inkling-finer.gguf", "GGUF-DUMMY-FINER-PAYLOAD!!\n".repeat(96)),
      large: writeFixtureFile(fixturesDir, "Muse-Glimmer.gguf", "GGUF-DUMMY-LARGE\n".repeat(32)),
      leaf: writeFixtureFile(fixturesDir, "gemma-4-E4B-leaf.gguf", "GGUF-DUMMY-LEAF\n".repeat(16)),
    };
    manifestPath = path.join(fixturesDir, "models.fixture.json");
    fs.writeFileSync(manifestPath, JSON.stringify(buildFixtureManifest(artifacts), null, 2), "utf-8");
  });

  after(() => {
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("Test 1: the command installs, betters and goes back with the service of the app, on its own folder", () => {
    const dataDir = path.join(tmpRoot, "command");
    const run = (...args) => {
      const { status, stdout, stderr } = spawnSync(process.execPath, ["--import", 'data:text/javascript,import os from "node:os"; os.totalmem = () => 20 * 2 ** 30;', COMMAND, ...args, "--data", dataDir], {
        encoding: "utf8", env: { ...process.env, COCOON_MODELS_MANIFEST: manifestPath, COCOON_TIER: "" },
      });
      return { status, stderr, now: stdout && JSON.parse(stdout) };
    };
    assert.equal(run().now.installedModelPresent, false);
    assert.equal(run("back").status, 1);
    const { status, stderr, now } = run("install");
    assert.deepEqual([status, now.activeTier, now.activeVariantId, now.canUpgradePrecision], [0, "medium", "gsq_rco_q2_k_xl", true]);
    assert.match(stderr, /Local assistant is ready\.\n$/);
    const record = new ModelRegistryStore(dataDir).getActiveModel("medium");
    assert.deepEqual([record.files[0].sha256, fs.existsSync(record.files[0].path)], [artifacts.plain.sha256, true]);
    assert.equal(run("better").now.activeVariantId, "gsq_rco_q4_k_m");
    assert.match(run("better").stderr, /already at the best/);
    assert.equal(run("back").now.activeVariantId, "gsq_rco_q2_k_xl");
    assert.equal(run("remove").status, 2);
  });

  it("Test 2: ModelLifecycleService names no part of the engine, downloads & verifies, upgrades, and rolls back", async () => {
    const fullDataDir = path.join(tmpRoot, "lifecycle-full");
    const fullService = new ModelLifecycleService({
      dataDir: fullDataDir, modelsDir: path.join(fullDataDir, "models"),
      manifestPath, binDir: path.join(fullDataDir, "bin"), cocoonRoot: tmpRoot,
      hardwareOverrides: { platformId: "macos-arm64", cpuModel: "Apple M4 Pro", totalRamGb: 32, freeRamGb: 24, storage: { freeDiskGb: 1 } },
      skipHostProbes: true,
    });
    const fullStatus = fullService.getStatus();
    assert.equal(fullStatus.recommendedTier, "large");
    const combinedWarnings = [...fullStatus.warningsEn, ...fullStatus.warningsFr].join(" ").toLowerCase();
    for (const forbidden of ["glimmer", "gguf", "iq3", "mmap", "llama.cpp"]) {
      assert.equal(combinedWarnings.includes(forbidden), false, `Technical term '${forbidden}' leaked into warnings`);
    }

    const dataDir = path.join(tmpRoot, "lifecycle-flow");
    const binDir = path.join(dataDir, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(binDir, process.platform === "win32" ? "llama-server.exe" : "llama-server"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });

    const service16Gb = new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath, binDir, cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb: 16, freeRamGb: 6, storage: { freeDiskGb: 50 } },
      skipHostProbes: true,
    });
    const initial = service16Gb.getStatus();
    assert.equal(initial.ready, false);
    assert.equal(initial.installedModelPresent, false);
    assert.equal(initial.runtimePresent, true);
    assert.equal(initial.recommendedTier, "medium");
    assert.equal(initial.recommendedVariantId, "gsq_rco_q2_k_xl");

    const installEvents = [];
    const afterInstall = await service16Gb.prepareLocalModel({ onProgress: (ev) => installEvents.push(ev) });
    const phases = installEvents.map((e) => e.phase);
    for (const expected of ["checking", "downloading", "verifying", "activating", "done"]) {
      assert.ok(phases.includes(expected), `Expected progress phase '${expected}' in ${JSON.stringify(phases)}`);
    }
    assert.equal(afterInstall.ready, true);
    assert.equal(afterInstall.activeVariantId, "gsq_rco_q2_k_xl");
    assert.equal(afterInstall.canRollback, false);
    assert.equal(sha256(fs.readFileSync(path.join(dataDir, "models", artifacts.plain.filename))), artifacts.plain.sha256);

    // The files are there; what decides is whether the engine would start.
    const on = (totalRamGb, freeDiskGb = 50) => new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath, binDir, cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb, freeRamGb: 2, storage: { freeDiskGb } }, skipHostProbes: true,
    }).getStatus();
    const [weak, sold16, full] = [on(8), on(15.6), on(16, 0.2)];
    assert.deepEqual([weak, sold16, full].map((s) => [s.installedModelPresent, s.ready]), [[true, false], [true, true], [true, true]]);
    assert.ok(full.warningsEn.some((w) => /Low available storage/.test(w)));
    // A better version that has no room is not offered.
    assert.deepEqual([on(20, 0.5).canUpgradePrecision, on(20, 1).canUpgradePrecision], [false, true]);

    const service20Gb = new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath, binDir, cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb: 20, freeRamGb: 10, storage: { freeDiskGb: 50 } },
      skipHostProbes: true,
    });
    const upgradeCheck = service20Gb.getStatus();
    assert.equal(upgradeCheck.canUpgradePrecision, true);
    assert.equal(upgradeCheck.upgradeTargetQuantization, "GSQ-RCO Q4_K_M");

    const afterUpgrade = await service20Gb.prepareLocalModel({ upgrade: true });
    assert.equal(afterUpgrade.activeVariantId, "gsq_rco_q4_k_m");
    assert.equal(afterUpgrade.activeQuantization, "GSQ-RCO Q4_K_M");
    assert.equal(afterUpgrade.canUpgradePrecision, false);
    assert.equal(afterUpgrade.canRollback, true);
    assert.equal(afterUpgrade.rollbackCount, 1);
    // The better version asks for more than the first one did.
    assert.equal(on(16).ready, false);
    // Installed again on the smaller computer, the version that starts there takes its place.
    const again = await service16Gb.prepareLocalModel();
    assert.deepEqual([again.ready, again.activeVariantId, on(16).ready], [true, "gsq_rco_q2_k_xl", true]);
    await service16Gb.rollbackLocalModel();
    assert.equal(on(16).ready, false);

    const rbEvents = [];
    const afterRollback = await service20Gb.rollbackLocalModel((ev) => rbEvents.push(ev));
    assert.ok(rbEvents.some((e) => e.phase === "done"));
    assert.equal(afterRollback.activeVariantId, "gsq_rco_q2_k_xl");
    assert.equal(afterRollback.activeQuantization, "GSQ-RCO Q2_K_XL");
    assert.equal(afterRollback.canRollback, false);
    assert.equal(afterRollback.rollbackCount, 0);
  });

  it("Test 3: a model too large for the computer does not stand before one that starts", async () => {
    const dataDir = path.join(tmpRoot, "lifecycle-sizes");
    const binDir = path.join(dataDir, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(binDir, process.platform === "win32" ? "llama-server.exe" : "llama-server"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const mac = { platformId: "macos-arm64", cpuModel: "Apple M4 Pro" };
    const on = (totalRamGb, freeDiskGb = 50) => new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath, binDir, cocoonRoot: tmpRoot,
      hardwareOverrides: { ...mac, totalRamGb, freeRamGb: 2, storage: { freeDiskGb } }, skipHostProbes: true,
    });
    const runs = (totalRamGb) => resolveRuntimeModel({ env: {}, manifestPath, stateDir: dataDir, hardwareOverrides: { ...mac, totalRamGb } }).tier;

    await on(24).prepareLocalModel();
    assert.deepEqual([on(24).getStatus().ready, on(16).getStatus().ready, runs(16)], [true, false, "large"]);
    // « Install » on the smaller computer: what the page calls ready is what runs.
    const smaller = await on(16).prepareLocalModel();
    assert.deepEqual([smaller.ready, smaller.activeTier, runs(16), runs(15.6), runs(24)], [true, "medium", "medium", "medium", "large"]);
    // Files that are there already ask for no room.
    assert.equal((await on(16, 0.2).prepareLocalModel()).ready, true);
  });

  it("Test 4: a computer with too little memory or a Mac with Intel downloads nothing, and one without fast graphics says that it is slow", async () => {
    const at = (name, hardwareOverrides) => new ModelLifecycleService({
      dataDir: path.join(tmpRoot, name), modelsDir: path.join(tmpRoot, name, "models"), manifestPath, binDir: tmpRoot, cocoonRoot: tmpRoot,
      hardwareOverrides: { storage: { freeDiskGb: 50 }, ...hardwareOverrides }, skipHostProbes: true,
    });
    const little = at("little-memory", { totalRamGb: 6 });
    await assert.rejects(little.prepareLocalModel(), /not have enough memory/);
    assert.deepEqual([little.getStatus().installedModelPresent, fs.existsSync(path.join(tmpRoot, "little-memory", "models"))], [false, false]);
    const intel = at("intel", { totalRamGb: 64, platformId: "macos-x64", cpuModel: "Intel Core i9" });
    await assert.rejects(intel.prepareLocalModel(), /needs a Mac with an Apple chip/);
    assert.deepEqual([intel.getStatus().ready, intel.getStatus().otherChip, fs.existsSync(path.join(tmpRoot, "intel", "models"))], [false, true, false]);
    const slow = (platformId, cpuModel) => at("slow", { totalRamGb: 32, platformId, cpuModel }).getStatus();
    assert.deepEqual(
      [slow("macos-arm64", "Apple M4 Max"), slow("macos-arm64", "Apple M4"), slow("windows-x64", "13th Gen Intel(R) Core(TM) i9"), slow("linux-x64", "AMD Ryzen 9 PRO")].map((s) => [s.recommendedTier, s.slow, s.otherChip]),
      [["large", undefined, undefined], ["medium", undefined, undefined], ["medium", true, undefined], ["medium", true, undefined]],
    );
  });

  it("Test 4b: a computer with 12 GB installs Cocoon Leaf and runs it, and keeps it when it has more", async () => {
    const dataDir = path.join(tmpRoot, "eight");
    const binDir = path.join(dataDir, "bin");
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(binDir, process.platform === "win32" ? "llama-server.exe" : "llama-server"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const on = (totalRamGb) => new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath, binDir, cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb, freeRamGb: 2, storage: { freeDiskGb: 50 } }, skipHostProbes: true,
    });
    assert.deepEqual([on(11.6).getStatus().recommendedTier, on(11.6).getStatus().ready], ["small", false]);
    const done = await on(11.6).prepareLocalModel();
    assert.deepEqual([done.ready, done.activeTier, done.activeVariantId], [true, "small", "qat_q4_0"]);
    const runs = resolveRuntimeModel({ env: {}, manifestPath, stateDir: dataDir, hardwareOverrides: { totalRamGb: 11.6 } });
    assert.deepEqual([runs.tier, runs.adapterId], ["small", "gemma-4-e4b"]);
    // More memory: Cocoon is offered, and until then the one that is there answers.
    assert.deepEqual([on(16).getStatus().recommendedTier, on(16).getStatus().activeTier, on(16).getStatus().ready], ["medium", "small", true]);
    // The same file without a record, and one given by hand.
    const found = resolveRuntimeModel({ env: {}, manifestPath, modelsDir: path.join(dataDir, "models"), hardwareOverrides: { totalRamGb: 16 } });
    assert.equal(found.tier, "small");
    const own = path.join(dataDir, "my-own-gemma-4-e4b.gguf");
    fs.copyFileSync(artifacts.leaf.filePath, own);
    assert.equal(resolveRuntimeModel({ env: {}, modelPath: own, manifestPath }).tier, "small");
  });

  /** A model that comes from `url`, of the size that is said, on a computer with this much free. */
  const from = (name, url, sizeBytes) => {
    const dataDir = path.join(tmpRoot, name);
    const manifest = buildFixtureManifest(artifacts);
    Object.assign(manifest.tiers.medium.variants[0].files[0], { url, sizeBytes });
    fs.mkdirSync(dataDir, { recursive: true });
    const own = path.join(dataDir, "models.json");
    fs.writeFileSync(own, JSON.stringify(manifest));
    const part = path.join(dataDir, "models", ".staging", "gsq_rco_q2_k_xl-testrev0003", `${artifacts.plain.filename}.part`);
    const on = (freeDiskGb) => new ModelLifecycleService({
      dataDir, modelsDir: path.join(dataDir, "models"), manifestPath: own, binDir: path.join(dataDir, "bin"), cocoonRoot: tmpRoot,
      hardwareOverrides: { totalRamGb: 16, freeRamGb: 6, storage: { freeDiskGb } }, skipHostProbes: true,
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
      const { on, last } = from("lifecycle-cut", `http://127.0.0.1:${server.address().port}/`, 4000);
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
    const { on, last, part } = from("lifecycle-room", "http://127.0.0.1:9/", 5 * GB);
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
      fs.copyFileSync(artifacts.plain.filePath, path.join(dir, artifacts.plain.filename));
    }
    const hardwareOverrides = { totalRamGb: 16, storage: { freeDiskGb: 50 } };
    const status = new ModelLifecycleService({ dataDir, modelsDir, manifestPath, binDir: dataDir, cocoonRoot: tmpRoot, hardwareOverrides, skipHostProbes: true }).getStatus();
    assert.equal(status.activeTier, "medium");
    const { modelPath } = resolveRuntimeModel({ env: {}, tier: "medium", manifestPath, modelsDir, stateDir: dataDir, hardwareOverrides });
    assert.equal(modelPath, path.join(dataDir, "models", artifacts.plain.filename));
  });
});
