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
import { LEAST_REPORTED_GB } from "../packages/shared/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.resolve(__dirname, "..", "manifests", "models.v1.json");
const REAL_MANIFEST = loadModelManifest(MANIFEST_PATH);

function makeSimulatedHardware({
  totalRamGb,
  freeRamGb = Math.max(2, totalRamGb - 4),
  freeDiskGb = 120,
  gpu = {
    available: true,
    backend: "metal",
    name: "Apple Silicon GPU",
    vramGb: Math.round(totalRamGb * 0.75 * 100) / 100,
    unifiedMemory: true,
  },
  platformId = "macos-arm64",
  cpuModel = "Apple M4 Pro",
} = {}) {
  return detectHardware({
    skipHostProbes: true,
    overrides: {
      platformId,
      cpuModel,
      totalRamGb,
      freeRamGb,
      gpu,
      storage: {
        targetDir: "/simulated/cocoon/models",
        freeDiskGb,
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
  });

  it("maps the 5 supported platforms and a Mac with Intel, and parses Linux /proc/cpuinfo, macOS vm_stat, and nvidia-smi", () => {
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

describe("Which size a computer gets, with the real manifests/models.v1.json", () => {
  const nvidia = { available: true, backend: "cuda", name: "NVIDIA GeForce RTX 4090", vramGb: 24, unifiedMemory: false };
  for (const [what, host, tier] of [
    ["a Mac with a plain chip", { totalRamGb: 16, cpuModel: "Apple M2" }, "medium"],
    ["a Mac with a plain chip and much memory", { totalRamGb: 32, cpuModel: "Apple M4" }, "medium"],
    ["a Mac with a Pro chip and 18 GB", { totalRamGb: 18, cpuModel: "Apple M3 Pro" }, "medium"],
    ["a Mac with a Pro chip and 24 GB", { totalRamGb: 24, cpuModel: "Apple M4 Pro" }, "large"],
    ["a Mac with a Max chip", { totalRamGb: 64, cpuModel: "Apple M2 Max" }, "large"],
    ["a Mac with an Ultra chip", { totalRamGb: 192, cpuModel: "Apple M3 Ultra" }, "large"],
    // Its card is not used yet: Max would take minutes for its first word.
    ["a PC with a strong card", { platformId: "windows-x64", totalRamGb: 64, cpuModel: "AMD Ryzen 9", gpu: nvidia }, "medium"],
    ["a PC whose processor is called Pro", { platformId: "windows-x64", totalRamGb: 64, cpuModel: "AMD Ryzen 7 PRO 7840U" }, "medium"],
  ]) {
    it(`${what}: ${tier}`, () => {
      const rec = selectTierAndVariant(makeSimulatedHardware(host), REAL_MANIFEST);
      assert.equal(rec.tier, tier);
      // The first one is the one that was measured, whatever the memory: a more precise one is only offered.
      assert.equal(rec.variantId, REAL_MANIFEST.tiers[tier].defaultVariantId);
      assert.equal(rec.memoryCheck.fits, true);
    });
  }

  it("takes a version trained for Cocoon before the one that is measured", () => {
    const manifest = structuredClone(REAL_MANIFEST);
    manifest.tiers.medium.variants[1].files.push({ role: "tuning", filename: "t.gguf", sizeBytes: 1 });
    const at = (totalRamGb) => selectTierAndVariant(makeSimulatedHardware({ totalRamGb, cpuModel: "Apple M4" }), manifest).variantId;
    assert.equal(at(24), manifest.tiers.medium.variants[1].id);
    assert.equal(at(16), manifest.tiers.medium.defaultVariantId, "it needs more memory than there is");
  });

  it("a computer sold with 12 or 16 GB tells of a little less, and is taken", () => {
    const at = (totalRamGb) => selectTierAndVariant(makeSimulatedHardware({ totalRamGb, cpuModel: "Apple M2" }), REAL_MANIFEST);
    assert.deepEqual([11.6, LEAST_REPORTED_GB, LEAST_REPORTED_GB - 0.1].map((ram) => [at(ram).tier, at(ram).memoryCheck.fits]), [["small", true], ["small", true], ["small", false]]);
    assert.deepEqual([15.1, 15.2, 15.61].map((ram) => at(ram).tier), ["small", "medium", "medium"]);
  });

  for (const [platformId, cpuModel, at24] of [["macos-arm64", "Apple M4", "medium"], ["macos-arm64", "Apple M4 Pro", "large"], ["windows-x64", "AMD Ryzen 7", "medium"], ["linux-x64", "AMD Ryzen 7", "medium"]]) {
    it(`${platformId}, ${cpuModel}: the size follows the memory from 7 to 24 GB`, () => {
      const got = [7, 8, 12, 15.6, 16, 24].map((totalRamGb) => {
        const { tier, memoryCheck } = selectTierAndVariant(makeSimulatedHardware({ platformId, cpuModel, totalRamGb }), REAL_MANIFEST);
        return `${totalRamGb} ${tier} ${memoryCheck.fits}`;
      });
      assert.deepEqual(got, ["7 small false", "8 small false", "12 small true", "15.6 medium true", "16 medium true", `24 ${at24} true`]);
    });
  }

  it("a full disk never leads to Cocoon Leaf", () => {
    for (const host of [{ totalRamGb: 16 }, { totalRamGb: 32, cpuModel: "Apple M4 Pro" }]) {
      // Room for Cocoon Leaf, none for Cocoon Silk.
      const { tier, memoryCheck } = selectTierAndVariant(makeSimulatedHardware({ ...host, freeDiskGb: 6 }), REAL_MANIFEST);
      assert.deepEqual([tier, memoryCheck.fits], ["medium", false]);
      assert.match(memoryCheck.blockingReason, /Insufficient free disk space/);
    }
  });

  it("a size that is asked for is the one that is given", () => {
    const at = (totalRamGb, preferred) => selectTierAndVariant(makeSimulatedHardware({ totalRamGb, cpuModel: "Apple M4 Pro" }), REAL_MANIFEST, preferred).tier;
    assert.deepEqual([at(64, "small"), at(8, "medium"), at(8, "large"), at(16, "large")], ["small", "medium", "medium", "medium"]);
  });
});

describe("Safety checks — disk, memory and CPU fallback", () => {
  it("falls back on Cocoon when the disk has no room for Max", () => {
    const rec = selectTierAndVariant(makeSimulatedHardware({ totalRamGb: 24, freeDiskGb: 12 }), REAL_MANIFEST);
    assert.equal(rec.tier, "medium");
    assert.equal(rec.memoryCheck.fits, true);
  });

  it("gives a size and the reason, when the memory or the disk is not enough", () => {
    const lowRamRec = selectTierAndVariant(makeSimulatedHardware({ totalRamGb: 4, freeDiskGb: 100 }), REAL_MANIFEST);
    assert.equal(lowRamRec.tier, "small");
    assert.equal(lowRamRec.memoryCheck.fits, false);
    assert.match(lowRamRec.memoryCheck.blockingReason ?? "", /Insufficient system RAM/i);

    const noDiskRec = selectTierAndVariant(makeSimulatedHardware({ totalRamGb: 16, freeDiskGb: 1 }), REAL_MANIFEST);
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
    assert.equal(lowVramRec.tier, "medium");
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
    assert.equal(strongCudaRec.tier, "medium");
    assert.equal(strongCudaRec.executionMode, "gpu");
  });
});
