import { execFile } from "node:child_process";
import { buildLlamaServerSpawnEnv } from "./engineEnv.js";
import type { GpuInfo } from "./types.js";

const NO_CARD: GpuInfo = { available: false, backend: "none", name: "None", vramGb: 0, unifiedMemory: false };

/**
 * Cards with memory of their own. A graphics part that takes the memory of the computer (« Radeon Graphics », « Iris Xe »,
 * « Arc Graphics ») would hold the model twice, and what is not known by its name is left alone.
 */
const CARD = /\b(?:NVIDIA|GeForce|Quadro|Tesla)\b|\bRadeon\b.*\b(?:RX|Pro)\b\D{0,4}\d|\bArc\b.*\b[AB]\d{3}/i;
const LINE = /^\s*(\w+): (.+) \((\d+) MiB, \d+ MiB free\)\s*$/gm;
/** Less memory helps too little. A card sold with 6 GB says a little less. */
const LEAST_CARD_GB = 5.7;
/** The first look can be slow: an antivirus reads the engine first. */
const LOOK_MS = 10_000;

/** The card with the most memory in what `llama-server --list-devices` says. */
export function cardIn(listing: string): GpuInfo {
  return [...listing.matchAll(LINE)]
    .filter(([, , name]) => CARD.test(name!))
    .map(([, device, name, mib]): GpuInfo => ({ available: true, backend: "vulkan", name: name!, device, vramGb: Math.round((Number(mib) / 1024) * 100) / 100, unifiedMemory: false }))
    .filter(({ vramGb }) => vramGb >= LEAST_CARD_GB)
    .sort((a, b) => b.vramGb - a.vramGb)[0] ?? NO_CARD;
}

let card = NO_CARD;
let look: Promise<GpuInfo> | undefined;

/** The card found by `lookForCard`. Before the look, and on a Mac, there is none. */
export const cardSeen = (): GpuInfo => card;

/** Asks the engine which card it can use. Once: a card does not come while Cocoon runs. */
export function lookForCard(enginePath: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Promise<GpuInfo> {
  return (look ??= new Promise((tell) => {
    if (platform === "darwin") return tell(NO_CARD);
    execFile(enginePath, ["--list-devices"], { env: buildLlamaServerSpawnEnv(enginePath, env), timeout: LOOK_MS, windowsHide: true }, (error, listing) => {
      card = error ? NO_CARD : cardIn(listing);
      tell(card);
    });
  }));
}
