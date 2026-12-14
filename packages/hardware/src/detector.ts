import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PlatformId } from "@cocoon/shared";
import type {
  DetectHardwareOptions,
  GpuInfo,
  HardwareOverrides,
  HardwareProfile,
  IsaFlags,
  StorageInfo,
} from "./types.js";

const BYTES_PER_GIB = 1024 ** 3;
const DEFAULT_PROBE_TIMEOUT_MS = 2_500;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function safeExecFile(command: string, args: string[], timeoutMs: number): string | null {
  try {
    return execFileSync(command, args, {
      encoding: "utf-8",
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Map Node.js `process.platform` and `process.arch` to a Cocoon `PlatformId`.
 */
export function resolvePlatformId(platform: string, arch: string): PlatformId {
  const isArm = arch === "arm64" || arch === "aarch64";
  if (platform === "darwin") {
    return isArm ? "macos-arm64" : "macos-x64";
  }
  if (platform === "win32") {
    return isArm ? "windows-arm64" : "windows-x64";
  }
  return isArm ? "linux-arm64" : "linux-x64";
}

function platformDefaults(platformId: PlatformId): { osName: string; arch: string } {
  switch (platformId) {
    case "macos-arm64":
      return { osName: "macOS", arch: "arm64" };
    case "macos-x64":
      return { osName: "macOS", arch: "x64" };
    case "windows-x64":
      return { osName: "Windows", arch: "x64" };
    case "windows-arm64":
      return { osName: "Windows", arch: "arm64" };
    case "linux-x64":
      return { osName: "Linux", arch: "x64" };
    case "linux-arm64":
      return { osName: "Linux", arch: "arm64" };
  }
}

function resolveExistingAncestor(targetDir: string): string {
  let current = path.resolve(targetDir);
  for (let depth = 0; depth < 32; depth += 1) {
    if (fs.existsSync(current)) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return os.homedir() || process.cwd();
}

/**
 * Parse macOS `vm_stat` output to compute immediately reclaimable RAM in bytes.
 */
export function parseMacVmStatFreeBytes(vmStatOutput: string): number | null {
  const pageSizeMatch = vmStatOutput.match(/page size of (\d+) bytes/i);
  const pageSize = pageSizeMatch ? Number(pageSizeMatch[1]) : 16_384;
  if (!Number.isFinite(pageSize) || pageSize <= 0) {
    return null;
  }

  const readPages = (label: string): number => {
    const match = vmStatOutput.match(new RegExp(`${label}:\\s+(\\d+)\\.?`, "i"));
    return match ? Number(match[1]) : 0;
  };

  const freePages = readPages("Pages free");
  const inactivePages = readPages("Pages inactive");
  const speculativePages = readPages("Pages speculative");
  const purgeablePages = readPages("Pages purgeable");
  const totalAvailablePages = freePages + inactivePages + speculativePages + purgeablePages;
  return totalAvailablePages > 0 ? totalAvailablePages * pageSize : null;
}

/**
 * Parse Linux `/proc/cpuinfo` text for CPU model name and SIMD/ISA flags.
 */
export function parseLinuxCpuInfo(cpuInfoText: string, arch: string): { cpuModel: string; isaFlags: IsaFlags } {
  const modelMatch =
    cpuInfoText.match(/^model name\s*:\s*(.+)$/im) ??
    cpuInfoText.match(/^Model\s*:\s*(.+)$/im) ??
    cpuInfoText.match(/^Hardware\s*:\s*(.+)$/im);
  const cpuModel = modelMatch ? modelMatch[1].trim() : "Unknown CPU";

  const flagsMatch =
    cpuInfoText.match(/^flags\s*:\s*(.+)$/im) ??
    cpuInfoText.match(/^Features\s*:\s*(.+)$/im);
  const tokens = new Set(
    (flagsMatch ? flagsMatch[1] : "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean),
  );

  const isArm = arch === "arm64" || arch === "aarch64";
  return {
    cpuModel,
    isaFlags: {
      avx2: tokens.has("avx2"),
      fma: tokens.has("fma"),
      f16c: tokens.has("f16c"),
      neon: isArm || tokens.has("neon") || tokens.has("asimd"),
    },
  };
}

/**
 * Parse `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits` output.
 */
export function parseNvidiaSmiOutput(output: string): GpuInfo | null {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  let bestGpu: GpuInfo | null = null;

  for (const line of lines) {
    const parts = line.split(",").map((part) => part.trim());
    if (parts.length < 2) {
      continue;
    }
    const name = parts[0];
    const vramMiB = Number(parts[1]);
    if (!name || !Number.isFinite(vramMiB) || vramMiB <= 0) {
      continue;
    }
    const vramGb = round2(vramMiB / 1024);
    if (!bestGpu || vramGb > bestGpu.vramGb) {
      bestGpu = {
        available: true,
        backend: "cuda",
        name,
        vramGb,
        unifiedMemory: false,
      };
    }
  }
  return bestGpu;
}

function detectFreeRamGb(platform: string, timeoutMs: number): number {
  if (platform === "darwin") {
    const vmStat = safeExecFile("vm_stat", [], timeoutMs);
    const availableBytes = vmStat ? parseMacVmStatFreeBytes(vmStat) : null;
    if (availableBytes !== null) {
      return round2(availableBytes / BYTES_PER_GIB);
    }
  } else if (platform === "linux") {
    try {
      const meminfo = fs.readFileSync("/proc/meminfo", "utf-8");
      const availMatch = meminfo.match(/^MemAvailable:\s+(\d+)\s+kB/m);
      if (availMatch) {
        return round2((Number(availMatch[1]) * 1024) / BYTES_PER_GIB);
      }
    } catch {
      // Fall back to os.freemem() below.
    }
  }
  return round2(os.freemem() / BYTES_PER_GIB);
}

function detectCpuAndIsa(
  platform: string,
  arch: string,
  timeoutMs: number,
): { cpuModel: string; cpuCores: number; isaFlags: IsaFlags } {
  const cpus = os.cpus();
  const cpuCores = Math.max(1, cpus.length);
  let cpuModel = cpus[0]?.model?.trim() || "Unknown CPU";
  const isArm = arch === "arm64" || arch === "aarch64";

  if (platform === "darwin") {
    const brand = safeExecFile("sysctl", ["-n", "machdep.cpu.brand_string"], timeoutMs);
    if (brand) {
      cpuModel = brand;
    }
    if (isArm) {
      const neonFlag = safeExecFile("sysctl", ["-n", "hw.optional.neon"], timeoutMs);
      return {
        cpuModel,
        cpuCores,
        isaFlags: {
          avx2: false,
          fma: false,
          f16c: false,
          neon: neonFlag !== "0",
        },
      };
    }
    const features = [
      safeExecFile("sysctl", ["-n", "machdep.cpu.features"], timeoutMs) ?? "",
      safeExecFile("sysctl", ["-n", "machdep.cpu.leaf7_features"], timeoutMs) ?? "",
    ]
      .join(" ")
      .toLowerCase();
    const tokens = new Set(features.split(/\s+/).filter(Boolean));
    return {
      cpuModel,
      cpuCores,
      isaFlags: {
        avx2: tokens.has("avx2"),
        fma: tokens.has("fma"),
        f16c: tokens.has("f16c"),
        neon: false,
      },
    };
  }

  if (platform === "linux") {
    try {
      const cpuinfo = fs.readFileSync("/proc/cpuinfo", "utf-8");
      const parsed = parseLinuxCpuInfo(cpuinfo, arch);
      return {
        cpuModel: parsed.cpuModel !== "Unknown CPU" ? parsed.cpuModel : cpuModel,
        cpuCores,
        isaFlags: parsed.isaFlags,
      };
    } catch {
      // Fall through to safe defaults.
    }
  }

  return {
    cpuModel,
    cpuCores,
    isaFlags: {
      avx2: !isArm,
      fma: !isArm,
      f16c: !isArm,
      neon: isArm,
    },
  };
}

function detectGpu(
  platform: string,
  arch: string,
  cpuModel: string,
  totalRamGb: number,
  timeoutMs: number,
): GpuInfo {
  const isArm = arch === "arm64" || arch === "aarch64";

  if (platform === "darwin") {
    if (isArm) {
      return {
        available: true,
        backend: "metal",
        name: `${cpuModel} Integrated GPU`,
        vramGb: round2(totalRamGb * 0.75),
        unifiedMemory: true,
      };
    }
    const ioregOut = safeExecFile("ioreg", ["-rc", "IOAccelerator"], timeoutMs);
    if (ioregOut && ioregOut.length > 0) {
      const modelMatch = ioregOut.match(/"model"\s*=\s*"([^"]+)"/i);
      return {
        available: true,
        backend: "metal",
        name: modelMatch ? modelMatch[1] : "macOS Metal GPU",
        vramGb: round2(Math.min(totalRamGb * 0.5, 8)),
        unifiedMemory: false,
      };
    }
    return { available: false, backend: "none", name: "None", vramGb: 0, unifiedMemory: false };
  }

  const nvidiaOut = safeExecFile(
    "nvidia-smi",
    ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
    timeoutMs,
  );
  if (nvidiaOut) {
    const parsed = parseNvidiaSmiOutput(nvidiaOut);
    if (parsed) {
      return parsed;
    }
  }

  if (platform === "win32") {
    const psOut = safeExecFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-CimInstance Win32_VideoController | Select-Object -First 1 Name,AdapterRAM | ConvertTo-Json -Compress",
      ],
      timeoutMs,
    );
    if (psOut) {
      try {
        const parsed = JSON.parse(psOut) as { Name?: string; AdapterRAM?: number };
        const name = parsed.Name?.trim() || "Windows GPU";
        const vramGb =
          typeof parsed.AdapterRAM === "number" && parsed.AdapterRAM > 0
            ? round2(parsed.AdapterRAM / BYTES_PER_GIB)
            : 0;
        if (vramGb > 0) {
          return {
            available: true,
            backend: /nvidia/i.test(name) ? "cuda" : "vulkan",
            name,
            vramGb,
            unifiedMemory: isArm,
          };
        }
      } catch {
        // Ignore unparseable PowerShell output and fall back cleanly.
      }
    }
    return { available: false, backend: "none", name: "None", vramGb: 0, unifiedMemory: false };
  }

  if (platform === "linux") {
    if (fs.existsSync("/dev/dri/renderD128")) {
      const vulkanOut = safeExecFile("vulkaninfo", ["--summary"], timeoutMs);
      if (vulkanOut) {
        const nameMatch = vulkanOut.match(/deviceName\s*=\s*(.+)$/im);
        return {
          available: true,
          backend: "vulkan",
          name: nameMatch ? nameMatch[1].trim() : "Linux Vulkan GPU",
          vramGb: round2(Math.min(totalRamGb * 0.5, 8)),
          unifiedMemory: isArm,
        };
      }
    }
  }

  return { available: false, backend: "none", name: "None", vramGb: 0, unifiedMemory: false };
}

function detectFreeDiskGb(existingDir: string, platform: string, timeoutMs: number): { freeDiskGb: number; method: string } {
  try {
    const stats = fs.statfsSync(existingDir);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    if (Number.isFinite(freeBytes) && freeBytes >= 0) {
      return { freeDiskGb: round2(freeBytes / BYTES_PER_GIB), method: "statfsSync" };
    }
  } catch {
    // Fall through to OS-specific command probe.
  }

  if (platform !== "win32") {
    const dfOut = safeExecFile("df", ["-k", existingDir], timeoutMs);
    if (dfOut) {
      const lines = dfOut.split(/\r?\n/).filter(Boolean);
      const cols = lines[lines.length - 1]?.trim().split(/\s+/);
      const availKb = cols && cols.length >= 4 ? Number(cols[3]) : Number.NaN;
      if (Number.isFinite(availKb) && availKb >= 0) {
        return { freeDiskGb: round2((availKb * 1024) / BYTES_PER_GIB), method: "df" };
      }
    }
  }

  return { freeDiskGb: 0, method: "fallback-unknown" };
}

function detectSsdStatus(existingDir: string, platform: string, timeoutMs: number): { isSsd: boolean; method: string } {
  if (platform === "darwin") {
    const info = safeExecFile("diskutil", ["info", existingDir], timeoutMs);
    if (info) {
      if (/Solid State:\s*Yes/i.test(info) || /Protocol:\s*(Apple Fabric|NVMe|PCI-Express)/i.test(info)) {
        return { isSsd: true, method: "diskutil" };
      }
      if (/Solid State:\s*No/i.test(info)) {
        return { isSsd: false, method: "diskutil" };
      }
    }
    return { isSsd: true, method: "darwin-default" };
  }

  if (platform === "linux") {
    const dfOut = safeExecFile("df", ["-P", existingDir], timeoutMs);
    if (dfOut) {
      const lines = dfOut.split(/\r?\n/).filter(Boolean);
      const devicePath = lines[lines.length - 1]?.trim().split(/\s+/)[0] ?? "";
      const devName = path.basename(devicePath);
      const blockCandidates = [
        devName.replace(/p\d+$/, ""),
        devName.replace(/\d+$/, ""),
        devName,
      ];
      for (const candidate of blockCandidates) {
        const rotPath = `/sys/block/${candidate}/queue/rotational`;
        if (fs.existsSync(rotPath)) {
          try {
            const val = fs.readFileSync(rotPath, "utf-8").trim();
            return { isSsd: val === "0", method: `sysfs:${candidate}` };
          } catch {
            // Try next candidate.
          }
        }
      }
    }
    return { isSsd: true, method: "linux-fallback" };
  }

  if (platform === "win32") {
    const psOut = safeExecFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-PhysicalDisk | Select-Object -First 1 -ExpandProperty MediaType",
      ],
      timeoutMs,
    );
    if (psOut) {
      if (/SSD|NVMe/i.test(psOut)) {
        return { isSsd: true, method: "powershell-Get-PhysicalDisk" };
      }
      if (/HDD/i.test(psOut)) {
        return { isSsd: false, method: "powershell-Get-PhysicalDisk" };
      }
    }
    return { isSsd: true, method: "windows-fallback" };
  }

  return { isSsd: true, method: "default" };
}

function detectStorage(targetDir: string, platform: string, timeoutMs: number): StorageInfo {
  const resolvedTarget = path.resolve(targetDir);
  const existingAncestor = resolveExistingAncestor(resolvedTarget);
  const disk = detectFreeDiskGb(existingAncestor, platform, timeoutMs);
  const ssd = detectSsdStatus(existingAncestor, platform, timeoutMs);
  return {
    targetDir: resolvedTarget,
    freeDiskGb: disk.freeDiskGb,
    isSsd: ssd.isSsd,
    detectionMethod: `${disk.method}+${ssd.method}`,
  };
}

function applyOverrides(base: HardwareProfile, overrides?: HardwareOverrides): HardwareProfile {
  if (!overrides) {
    return base;
  }
  const platformId = overrides.platformId ?? base.platformId;
  const derivedPlatform = overrides.platformId ? platformDefaults(overrides.platformId) : null;

  return {
    platformId,
    osName: overrides.osName ?? derivedPlatform?.osName ?? base.osName,
    arch: overrides.arch ?? derivedPlatform?.arch ?? base.arch,
    totalRamGb: overrides.totalRamGb ?? base.totalRamGb,
    freeRamGb: overrides.freeRamGb ?? base.freeRamGb,
    cpuModel: overrides.cpuModel ?? base.cpuModel,
    cpuCores: overrides.cpuCores ?? base.cpuCores,
    isaFlags: {
      ...base.isaFlags,
      ...(overrides.isaFlags ?? {}),
    },
    gpu: {
      ...base.gpu,
      ...(overrides.gpu ?? {}),
    },
    storage: {
      ...base.storage,
      ...(overrides.storage ?? {}),
    },
  };
}

function createBaselineProfile(targetDir: string): HardwareProfile {
  const platformId = resolvePlatformId(process.platform, os.arch());
  const defaults = platformDefaults(platformId);
  const isArm = defaults.arch === "arm64";
  return {
    platformId,
    osName: defaults.osName,
    arch: defaults.arch,
    totalRamGb: 16,
    freeRamGb: 10,
    cpuModel: "Simulated CPU",
    cpuCores: 8,
    isaFlags: {
      avx2: !isArm,
      fma: !isArm,
      f16c: !isArm,
      neon: isArm,
    },
    gpu: {
      available: platformId === "macos-arm64",
      backend: platformId === "macos-arm64" ? "metal" : "none",
      name: platformId === "macos-arm64" ? "Apple Silicon GPU" : "None",
      vramGb: platformId === "macos-arm64" ? 12 : 0,
      unifiedMemory: platformId === "macos-arm64",
    },
    storage: {
      targetDir: path.resolve(targetDir),
      freeDiskGb: 100,
      isSsd: true,
      detectionMethod: "simulated-override",
    },
  };
}

/**
 * Detect real cross-platform hardware capabilities (macOS, Windows, Linux),
 * with optional deterministic overrides for cross-machine simulation and tests.
 */
export function detectHardware(options: DetectHardwareOptions = {}): HardwareProfile {
  const targetDir = options.targetDir ?? os.homedir() ?? process.cwd();
  if (options.skipHostProbes) {
    return applyOverrides(createBaselineProfile(targetDir), options.overrides);
  }

  const timeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const platform = process.platform;
  const arch = os.arch();
  const platformId = resolvePlatformId(platform, arch);
  const totalRamGb = round2(os.totalmem() / BYTES_PER_GIB);
  const freeRamGb = detectFreeRamGb(platform, timeoutMs);
  const { cpuModel, cpuCores, isaFlags } = detectCpuAndIsa(platform, arch, timeoutMs);
  const gpu = detectGpu(platform, arch, cpuModel, totalRamGb, timeoutMs);
  const storage = detectStorage(targetDir, platform, timeoutMs);

  const detected: HardwareProfile = {
    platformId,
    osName: `${platformDefaults(platformId).osName} ${os.release()}`,
    arch,
    totalRamGb,
    freeRamGb,
    cpuModel,
    cpuCores,
    isaFlags,
    gpu,
    storage,
  };

  return applyOverrides(detected, options.overrides);
}
