import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkMemoryFit,
  detectHardware,
  parseLinuxCpuInfo,
  parseMacVmStatFreeBytes,
  parseNvidiaSmiOutput,
  resolvePlatformId,
  selectTierAndVariant,
} from "../packages/hardware/dist/index.js";
import { loadModelManifest } from "../packages/model-manager/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.resolve(__dirname, "..", "manifests", "models.v1.json");
const REAL_MANIFEST = loadModelManifest(MANIFEST_PATH);

function makeSimulatedHardware({
  totalRamGb,
  freeRamGb = Math.max(2, totalRamGb - 4),
  freeDiskGb = 120,
  isSsd = true,
  gpu = {
    available: true,
    backend: "metal",
    name: "Apple Silicon GPU",
    vramGb: Math.round(totalRamGb * 0.75 * 100) / 100,
    unifiedMemory: true,
  },
  platformId = "macos-arm64",
} = {}) {
  return detectHardware({
    skipHostProbes: true,
    overrides: {
      platformId,
      totalRamGb,
      freeRamGb,
      gpu,
      storage: {
        targetDir: "/simulated/cocoon/models",
        freeDiskGb,
        isSsd,
        detectionMethod: "simulated",
      },
    },
  });
}

describe("Hardware detection — real host probe & cross-platform parsers", () => {
  it("detects real host hardware with valid RAM, CPU, ISA, GPU, and storage fields", () => {
    const profile = detectHardware();
    assert.ok(
      [
        "macos-arm64",
        "macos-x64",
        "windows-x64",
        "windows-arm64",
        "linux-x64",
        "linux-arm64",
      ].includes(profile.platformId),
      `Unexpected platformId: ${profile.platformId}`,
    );
    assert.ok(profile.totalRamGb > 0, "totalRamGb must be positive");
    assert.ok(profile.freeRamGb >= 0, "freeRamGb must be non-negative");
    assert.ok(profile.cpuCores >= 1, "cpuCores must be >= 1");
    assert.ok(profile.cpuModel.length > 0, "cpuModel must be non-empty");
    assert.equal(typeof profile.isaFlags.avx2, "boolean");
    assert.equal(typeof profile.isaFlags.fma, "boolean");
    assert.equal(typeof profile.isaFlags.f16c, "boolean");
    assert.equal(typeof profile.isaFlags.neon, "boolean");
    assert.equal(typeof profile.gpu.available, "boolean");
    assert.ok(profile.storage.freeDiskGb >= 0, "freeDiskGb must be non-negative");
    assert.equal(typeof profile.storage.isSsd, "boolean");
    assert.ok(profile.storage.detectionMethod.length > 0);
  });

  it("applies deterministic overrides cleanly on top of host detection", () => {
    const simulated = detectHardware({
      overrides: {
        platformId: "windows-x64",
        totalRamGb: 24,
        gpu: {
          available: true,
          backend: "cuda",
          name: "NVIDIA RTX 4080",
          vramGb: 16,
          unifiedMemory: false,
        },
        storage: {
          freeDiskGb: 200,
          isSsd: true,
        },
      },
    });
    assert.equal(simulated.platformId, "windows-x64");
    assert.equal(simulated.osName, "Windows");
    assert.equal(simulated.arch, "x64");
    assert.equal(simulated.totalRamGb, 24);
    assert.equal(simulated.gpu.backend, "cuda");
    assert.equal(simulated.gpu.vramGb, 16);
    assert.equal(simulated.storage.freeDiskGb, 200);
    assert.equal(simulated.storage.isSsd, true);
  });

  it("maps all 6 supported platforms and parses Linux /proc/cpuinfo, macOS vm_stat, and nvidia-smi", () => {
    assert.equal(resolvePlatformId("darwin", "arm64"), "macos-arm64");
    assert.equal(resolvePlatformId("darwin", "x64"), "macos-x64");
    assert.equal(resolvePlatformId("win32", "x64"), "windows-x64");
    assert.equal(resolvePlatformId("win32", "arm64"), "windows-arm64");
    assert.equal(resolvePlatformId("linux", "x64"), "linux-x64");
    assert.equal(resolvePlatformId("linux", "arm64"), "linux-arm64");

    const x64Info = parseLinuxCpuInfo(
      "model name\t: AMD Ryzen 7 7840U\nflags\t\t: fpu sse4_2 avx avx2 fma f16c\n",
      "x64",
    );
    assert.equal(x64Info.cpuModel, "AMD Ryzen 7 7840U");
    assert.deepEqual(x64Info.isaFlags, { avx2: true, fma: true, f16c: true, neon: false });

    const armInfo = parseLinuxCpuInfo(
      "Model\t\t: Ampere Altra\nFeatures\t: fp asimd crc32\n",
      "arm64",
    );
    assert.equal(armInfo.cpuModel, "Ampere Altra");
    assert.deepEqual(armInfo.isaFlags, { avx2: false, fma: false, f16c: false, neon: true });

    const vmStatBytes = parseMacVmStatFreeBytes(
      [
        "Mach Virtual Memory Statistics: (page size of 16384 bytes)",
        "Pages free: 1000.",
        "Pages inactive: 2000.",
        "Pages speculative: 500.",
        "Pages purgeable: 500.",
      ].join("\n"),
    );
    assert.equal(vmStatBytes, 4000 * 16384);

    const cudaGpu = parseNvidiaSmiOutput(
      "NVIDIA GeForce RTX 3060, 12288\nNVIDIA GeForce RTX 4090, 24576\n",
    );
    assert.ok(cudaGpu);
    assert.equal(cudaGpu.backend, "cuda");
    assert.equal(cudaGpu.name, "NVIDIA GeForce RTX 4090");
    assert.equal(cudaGpu.vramGb, 24);
    assert.equal(cudaGpu.unifiedMemory, false);
  });
});

describe("Tier & higher-precision selection matrix against real manifests/models.v1.json", () => {
  const matrix = [
    {
      ramGb: 8,
      expectedTier: "small",
      expectedVariant: "q4_k_m",
      expectedFamily: "nanbeige4.3-3b",
      expectedAdapter: "nanbeige-4.3",
      expectedUpgrade: false,
      expectedLazyPle: false,
    },
    {
      ramGb: 12,
      expectedTier: "small",
      expectedVariant: "q6_k",
      expectedFamily: "nanbeige4.3-3b",
      expectedAdapter: "nanbeige-4.3",
      expectedUpgrade: true,
      expectedLazyPle: false,
    },
    {
      ramGb: 14,
      expectedTier: "small",
      expectedVariant: "q8_0",
      expectedFamily: "nanbeige4.3-3b",
      expectedAdapter: "nanbeige-4.3",
      expectedUpgrade: true,
      expectedLazyPle: false,
    },
    {
      ramGb: 16,
      expectedTier: "medium",
      expectedVariant: "gsq_rco_q2_k_xl",
      expectedFamily: "inkling-2-mini",
      expectedAdapter: "inkling-2-mini",
      expectedUpgrade: false,
      expectedLazyPle: false,
    },
    {
      ramGb: 20,
      expectedTier: "medium",
      expectedVariant: "gsq_rco_iq3_xxs",
      expectedFamily: "inkling-2-mini",
      expectedAdapter: "inkling-2-mini",
      expectedUpgrade: true,
      expectedLazyPle: false,
    },
    {
      ramGb: 22,
      expectedTier: "medium",
      expectedVariant: "gsq_rco_iq3_s",
      expectedFamily: "inkling-2-mini",
      expectedAdapter: "inkling-2-mini",
      expectedUpgrade: true,
      expectedLazyPle: false,
    },
    {
      ramGb: 24,
      expectedTier: "large",
      expectedVariant: "gsq_rco_iq3_xxs",
      expectedFamily: "qwen4-35b-a3b",
      expectedAdapter: "qwen4-35b-a3b",
      expectedUpgrade: false,
      expectedLazyPle: true,
    },
    {
      ramGb: 32,
      expectedTier: "large",
      expectedVariant: "gsq_rco_iq3_s",
      expectedFamily: "qwen4-35b-a3b",
      expectedAdapter: "qwen4-35b-a3b",
      expectedUpgrade: true,
      expectedLazyPle: true,
    },
    {
      ramGb: 40,
      expectedTier: "large",
      expectedVariant: "ud_iq4_xs",
      expectedFamily: "qwen4-35b-a3b",
      expectedAdapter: "qwen4-35b-a3b",
      expectedUpgrade: true,
      expectedLazyPle: true,
    },
    {
      ramGb: 48,
      expectedTier: "large",
      expectedVariant: "ud_q4_k_m",
      expectedFamily: "qwen4-35b-a3b",
      expectedAdapter: "qwen4-35b-a3b",
      expectedUpgrade: true,
      expectedLazyPle: true,
    },
  ];

  for (const row of matrix) {
    it(`selects ${row.expectedTier}/${row.expectedVariant} (upgrade=${row.expectedUpgrade}, ple=${row.expectedLazyPle}) on ${row.ramGb} GB RAM`, () => {
      const hw = makeSimulatedHardware({ totalRamGb: row.ramGb });
      const rec = selectTierAndVariant(hw, REAL_MANIFEST);

      assert.equal(rec.tier, row.expectedTier);
      assert.equal(rec.variantId, row.expectedVariant);
      assert.equal(rec.modelFamily, row.expectedFamily);
      assert.equal(rec.adapterId, row.expectedAdapter);
      assert.equal(rec.upgradedPrecision, row.expectedUpgrade);
      assert.equal(rec.useLazyPleSsd, row.expectedLazyPle);
      assert.equal(rec.executionMode, "gpu");
      assert.equal(rec.memoryCheck.fits, true);
      assert.equal(rec.memoryCheck.blockingReason, undefined);
      assert.ok(rec.rationale.length > 0);
    });
  }

  it("upgrades Medium tier to UD-Q4_K_M when preferredTier='medium' on 32 GB RAM", () => {
    const hw = makeSimulatedHardware({ totalRamGb: 32 });
    const rec = selectTierAndVariant(hw, REAL_MANIFEST, "medium");
    assert.equal(rec.tier, "medium");
    assert.equal(rec.variantId, "ud_q4_k_m");
    assert.equal(rec.upgradedPrecision, true);
    assert.equal(rec.memoryCheck.fits, true);
  });

  it("handles real BIOS/kernel-reserved RAM on 8/16/32 GB machines without falsely rejecting or downgrading", () => {
    const real8g = makeSimulatedHardware({ totalRamGb: 7.75 });
    const rec8 = selectTierAndVariant(real8g, REAL_MANIFEST);
    assert.equal(rec8.tier, "small");
    assert.equal(rec8.variantId, "q4_k_m");
    assert.equal(rec8.memoryCheck.fits, true);

    const real16g = makeSimulatedHardware({ totalRamGb: 15.61 });
    const rec16 = selectTierAndVariant(real16g, REAL_MANIFEST);
    assert.equal(rec16.tier, "medium");
    assert.equal(rec16.variantId, "gsq_rco_q2_k_xl");
    assert.equal(rec16.memoryCheck.fits, true);

    const real32g = makeSimulatedHardware({ totalRamGb: 31.33 });
    const rec32 = selectTierAndVariant(real32g, REAL_MANIFEST);
    assert.equal(rec32.tier, "large");
    assert.equal(rec32.variantId, "gsq_rco_iq3_s");
    assert.equal(rec32.upgradedPrecision, true);
    assert.equal(rec32.memoryCheck.fits, true);

    // Genuinely undersized 6 GB machine must still be refused for 8 GB Small tier
    const real6g = makeSimulatedHardware({ totalRamGb: 6.0 });
    const fit6 = checkMemoryFit(real6g, REAL_MANIFEST.tiers.small.variants[0]);
    assert.equal(fit6.fits, false);
  });
});

describe("Safety checks — Qwen4 lazy PLE SSD warning, disk downgrade, RAM block, and CPU fallback", () => {
  it("sets useLazyPleSsd=true and warns clearly when Qwen4 PLE shard is on non-SSD storage", () => {
    const hddHost = makeSimulatedHardware({
      totalRamGb: 24,
      freeDiskGb: 120,
      isSsd: false,
    });
    const rec = selectTierAndVariant(hddHost, REAL_MANIFEST);
    assert.equal(rec.tier, "large");
    assert.equal(rec.variantId, "gsq_rco_iq3_xxs");
    assert.equal(rec.useLazyPleSsd, true);
    assert.equal(rec.memoryCheck.fits, true);
    assert.ok(
      rec.memoryCheck.warnings.some((w) => /non-SSD/i.test(w) && /PLE/i.test(w)),
      `Expected non-SSD PLE warning, got: ${JSON.stringify(rec.memoryCheck.warnings)}`,
    );

    const strictCheck = checkMemoryFit(
      hddHost,
      REAL_MANIFEST.tiers.large.variants[0],
      { strictSsdForLazyPle: true },
    );
    assert.equal(strictCheck.fits, false);
    assert.match(strictCheck.blockingReason ?? "", /SSD required/i);
  });

  it("gracefully downgrades from Large to Medium when disk lacks space for Qwen4 PLE shard", () => {
    const constrainedDiskHost = makeSimulatedHardware({
      totalRamGb: 24,
      freeDiskGb: 20,
      isSsd: true,
    });
    const rec = selectTierAndVariant(constrainedDiskHost, REAL_MANIFEST);
    assert.equal(rec.tier, "medium");
    assert.equal(rec.variantId, "gsq_rco_iq3_s");
    assert.equal(rec.useLazyPleSsd, false);
    assert.equal(rec.memoryCheck.fits, true);
    assert.match(rec.rationale, /Downgraded from large to medium/i);
    assert.match(rec.rationale, /disk space/i);
  });

  it("gracefully downgrades to Small when disk only fits Small tier", () => {
    const tinyDiskHost = makeSimulatedHardware({
      totalRamGb: 24,
      freeDiskGb: 6.5,
      isSsd: true,
    });
    const rec = selectTierAndVariant(tinyDiskHost, REAL_MANIFEST);
    assert.equal(rec.tier, "small");
    assert.equal(rec.variantId, "q8_0");
    assert.equal(rec.memoryCheck.fits, true);
    assert.match(rec.rationale, /Downgraded from large to small/i);
  });

  it("refuses launch safely when neither RAM nor disk can fit minimum tier", () => {
    const lowRamHost = makeSimulatedHardware({ totalRamGb: 4, freeDiskGb: 100 });
    const lowRamRec = selectTierAndVariant(lowRamHost, REAL_MANIFEST);
    assert.equal(lowRamRec.tier, "small");
    assert.equal(lowRamRec.memoryCheck.fits, false);
    assert.match(lowRamRec.memoryCheck.blockingReason ?? "", /Insufficient system RAM/i);

    const noDiskHost = makeSimulatedHardware({ totalRamGb: 16, freeDiskGb: 1 });
    const noDiskRec = selectTierAndVariant(noDiskHost, REAL_MANIFEST);
    assert.equal(noDiskRec.memoryCheck.fits, false);
    assert.match(noDiskRec.memoryCheck.blockingReason ?? "", /Insufficient free disk space/i);
  });

  it("falls back to CPU execution mode when GPU is unavailable or discrete VRAM is insufficient", () => {
    const cpuOnlyHost = makeSimulatedHardware({
      platformId: "linux-x64",
      totalRamGb: 16,
      gpu: {
        available: false,
        backend: "none",
        name: "None",
        vramGb: 0,
        unifiedMemory: false,
      },
    });
    const cpuRec = selectTierAndVariant(cpuOnlyHost, REAL_MANIFEST);
    assert.equal(cpuRec.tier, "medium");
    assert.equal(cpuRec.executionMode, "cpu");
    assert.equal(cpuRec.memoryCheck.recommendedExecutionMode, "cpu");
    assert.ok(cpuRec.memoryCheck.warnings.some((w) => /CPU execution mode/i.test(w)));

    const lowVramHost = makeSimulatedHardware({
      platformId: "windows-x64",
      totalRamGb: 24,
      gpu: {
        available: true,
        backend: "cuda",
        name: "NVIDIA GTX 1650",
        vramGb: 4,
        unifiedMemory: false,
      },
    });
    const lowVramRec = selectTierAndVariant(lowVramHost, REAL_MANIFEST);
    assert.equal(lowVramRec.tier, "large");
    assert.equal(lowVramRec.executionMode, "cpu");
    assert.ok(lowVramRec.memoryCheck.warnings.some((w) => /VRAM/i.test(w)));

    const strongCudaHost = makeSimulatedHardware({
      platformId: "linux-x64",
      totalRamGb: 32,
      gpu: {
        available: true,
        backend: "cuda",
        name: "NVIDIA RTX 4090",
        vramGb: 24,
        unifiedMemory: false,
      },
    });
    const strongCudaRec = selectTierAndVariant(strongCudaHost, REAL_MANIFEST);
    assert.equal(strongCudaRec.tier, "large");
    assert.equal(strongCudaRec.variantId, "gsq_rco_iq3_s");
    assert.equal(strongCudaRec.executionMode, "gpu");
  });
});
