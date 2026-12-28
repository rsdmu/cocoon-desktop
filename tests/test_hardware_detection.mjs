import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  cardIn,
  checkMemoryFit,
  detectHardware,
  lookForCard,
  parseLinuxCpuInfo,
  parseMacVmStatFreeBytes,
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
          backend: "vulkan",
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
    assert.equal(simulated.gpu.backend, "vulkan");
    assert.equal(simulated.gpu.vramGb, 16);
    assert.equal(simulated.storage.freeDiskGb, 200);
  });

  it("maps the 5 supported platforms and a Mac with Intel, and parses Linux /proc/cpuinfo and macOS vm_stat", () => {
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
  });
});

describe("The graphics card of a PC", () => {
  const listing = (...cards) => ["Available devices:", ...cards.map(([name, mib], i) => `  Vulkan${i}: ${name} (${mib} MiB, ${mib - 700} MiB free)`)].join("\n");
  const found = (...cards) => cardIn(listing(...cards));

  it("is the one with the most memory of its own, by the name the engine gives it", () => {
    const card = found(["Intel(R) UHD Graphics 770", 16229], ["NVIDIA GeForce RTX 3060", 12288], ["NVIDIA GeForce RTX 4090", 24564]);
    assert.deepEqual([card.available, card.device, card.name, card.vramGb], [true, "Vulkan2", "NVIDIA GeForce RTX 4090", 23.99]);
    for (const [name, mib] of [
      ["NVIDIA GeForce RTX 4060 Laptop GPU", 8188], ["NVIDIA GeForce GTX 1660 Ti", 6144], ["NVIDIA RTX A2000 12GB", 12282], ["Quadro RTX 4000", 8192], ["Tesla T4", 15360],
      ["AMD Radeon RX 7800 XT", 16368], ["AMD Radeon RX 6600 (RADV NAVI23)", 8176], ["AMD Radeon(TM) RX 6800M", 12272], ["AMD Radeon PRO W7600", 8176],
      ["Intel(R) Arc(TM) A770 Graphics", 16288], ["Intel(R) Arc(TM) B580 Graphics (BMG G21)", 12216],
    ]) assert.equal(found([name, mib]).available, true, name);
  });

  it("is none where the graphics part takes the memory of the computer, is unknown, or has too little", () => {
    for (const [name, mib] of [
      ["Intel(R) Iris(R) Xe Graphics", 16229], ["Intel(R) Arc(TM) Graphics", 18000], ["Intel(R) Arc(TM) 140V GPU (16GB)", 16288], ["AMD Radeon(TM) Graphics", 16000], ["AMD Radeon 780M Graphics (RADV PHOENIX)", 24000],
      ["AMD Radeon(TM) 8060S Graphics", 65000], ["llvmpipe (LLVM 17.0.6, 256 bits)", 31000], ["Apple M2 Max", 25559], ["NVIDIA GeForce GTX 1650", 4096], ["AMD Radeon RX 6400", 4080],
    ]) assert.equal(found([name, mib]).available, false, name);
    assert.equal(cardIn("Available devices:\n").available, false);
    assert.equal(cardIn("").available, false);
  });

  // Windows cannot start a script as if it were a program.
  it("is asked of the engine once, and a Mac asks nothing", { skip: process.platform === "win32" }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-card-"));
    try {
      const engine = path.join(dir, "llama-server");
      fs.writeFileSync(engine, `#!/bin/sh\necho "$@" >> "${dir}/asked"\necho "$LLAMA_OFFLINE" >> "${dir}/with"\necho '  Vulkan0: NVIDIA GeForce RTX 4070 (12282 MiB, 11000 MiB free)'\n`, { mode: 0o755 });
      const seen = [await lookForCard(engine, process.env, "linux"), await lookForCard(engine, process.env, "linux")];
      assert.deepEqual(seen.map((card) => card.device), ["Vulkan0", "Vulkan0"]);
      assert.equal(fs.readFileSync(path.join(dir, "asked"), "utf8"), "--list-devices\n");
      assert.equal(fs.readFileSync(path.join(dir, "with"), "utf8"), "1\n", "asked with what it is started with");
      const { platformId, gpu } = detectHardware();
      assert.equal(gpu.device, platformId.startsWith("macos-") ? undefined : "Vulkan0");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Which size a computer gets, with the real manifests/models.v1.json", () => {
  const nvidia = { available: true, backend: "vulkan", device: "Vulkan0", name: "NVIDIA GeForce RTX 4090", vramGb: 24, unifiedMemory: false };
  for (const [what, host, tier] of [
    ["a Mac with a plain chip", { totalRamGb: 16, cpuModel: "Apple M2" }, "medium"],
    ["a Mac with a plain chip and much memory", { totalRamGb: 32, cpuModel: "Apple M4" }, "medium"],
    ["a Mac with a Pro chip and 18 GB", { totalRamGb: 18, cpuModel: "Apple M3 Pro" }, "medium"],
    ["a Mac with a Pro chip and 24 GB", { totalRamGb: 24, cpuModel: "Apple M4 Pro" }, "large"],
    ["a Mac with a Max chip", { totalRamGb: 64, cpuModel: "Apple M2 Max" }, "large"],
    ["a Mac with an Ultra chip", { totalRamGb: 192, cpuModel: "Apple M3 Ultra" }, "large"],
    // Its card is used, and no figure says yet which card is enough for Max.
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

  it("a computer sold with 16 GB tells of a little less, and is taken", () => {
    const fits = (totalRamGb) => selectTierAndVariant(makeSimulatedHardware({ totalRamGb, cpuModel: "Apple M2" }), REAL_MANIFEST).memoryCheck.fits;
    assert.equal(fits(15.61), true);
    assert.equal(fits(LEAST_REPORTED_GB), true);
    assert.equal(fits(LEAST_REPORTED_GB - 0.1), false);
    assert.equal(fits(8), false);
  });
});

describe("Safety checks — disk, memory and CPU fallback", () => {
  it("falls back on Cocoon when the disk has no room for Max", () => {
    const rec = selectTierAndVariant(makeSimulatedHardware({ totalRamGb: 24, freeDiskGb: 12 }), REAL_MANIFEST);
    assert.equal(rec.tier, "medium");
    assert.equal(rec.memoryCheck.fits, true);
  });

  it("is Cocoon, with the reason, when neither memory nor disk is enough", () => {
    const lowRamRec = selectTierAndVariant(makeSimulatedHardware({ totalRamGb: 4, freeDiskGb: 100 }), REAL_MANIFEST);
    assert.equal(lowRamRec.tier, "medium");
    assert.equal(lowRamRec.memoryCheck.fits, false);
    assert.match(lowRamRec.memoryCheck.blockingReason ?? "", /Insufficient system RAM/i);

    const noDiskRec = selectTierAndVariant(makeSimulatedHardware({ totalRamGb: 16, freeDiskGb: 1 }), REAL_MANIFEST);
    assert.equal(noDiskRec.memoryCheck.fits, false);
    assert.match(noDiskRec.memoryCheck.blockingReason ?? "", /Insufficient free disk space/i);
  });

  it("falls back to CPU execution mode without a graphics part, and uses a card", () => {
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

    const cardHost = makeSimulatedHardware({
      platformId: "linux-x64",
      totalRamGb: 32,
      gpu: {
        available: true,
        backend: "vulkan",
        device: "Vulkan0",
        name: "NVIDIA GeForce RTX 4060",
        vramGb: 8,
        unifiedMemory: false,
      },
    });
    const cardRec = selectTierAndVariant(cardHost, REAL_MANIFEST);
    assert.equal(cardRec.tier, "medium");
    assert.equal(cardRec.executionMode, "gpu");
  });
});
