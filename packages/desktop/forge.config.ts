/**
 * Electron Forge packaging configuration for Cocoon (macOS Apple Silicon + staged resources).
 * Windows NSIS installers are built reproducibly via electron-builder.nsis.yml.
 *
 * Strictly offline-first: no telemetry hooks, no external runtime downloads.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const tier = (process.env.COCOON_TIER ?? "small").toLowerCase();
const stageDir =
  process.env.COCOON_STAGE_DIR ??
  path.resolve(repoRoot, "packaging", "staging", `macos-arm64-${tier}`);

/** What the staged folder holds, but for `app`, which Forge packs itself. Without a staged folder: what the checkout has. */
function resolveExtraResources(): string[] {
  if (fs.existsSync(stageDir)) {
    return fs.readdirSync(stageDir).filter((name) => name !== "app").map((name) => path.join(stageDir, name));
  }
  return [
    path.join(__dirname, "assets", "tessdata"),
    path.join(__dirname, "assets", "word"),
    ...["plugins", "examples", "manifests", "LICENSE", "NOTICE"].map((name) => path.join(repoRoot, name)),
  ].filter((source) => fs.existsSync(source));
}

export interface CocoonForgeMaker {
  name: string;
  platforms?: string[];
  config: Record<string, unknown>;
}

export interface CocoonForgeConfig {
  packagerConfig: {
    name: string;
    executableName: string;
    appBundleId: string;
    appCategoryType: string;
    asar: boolean;
    icon: string;
    extraResource: string[];
    osxSign?: Record<string, unknown>;
    osxNotarize?: Record<string, unknown>;
    ignore: RegExp[];
  };
  rebuildConfig: Record<string, unknown>;
  makers: CocoonForgeMaker[];
  publishers: never[];
}

const config: CocoonForgeConfig = {
  packagerConfig: {
    name: "Cocoon",
    executableName: "Cocoon",
    appBundleId: "org.cocoonlab.cocoon",
    appCategoryType: "public.app-category.productivity",
    asar: true,
    icon: path.join(__dirname, "assets", "icon", "cocoon"),
    extraResource: resolveExtraResources(),
    ignore: [
      /^\/src\/renderer/,
      /^\/out/,
      /^\/\.vite/,
      /\.map$/,
      /tsconfig.*\.json$/,
    ],
  },
  rebuildConfig: {},
  makers: [
    {
      name: "@electron-forge/maker-zip",
      platforms: ["darwin"],
      config: {
        arch: ["arm64"],
      },
    },
    {
      name: "@electron-forge/maker-dmg",
      platforms: ["darwin"],
      config: {
        name: `Cocoon-${tier}-macos-arm64`,
        format: "ULFO",
        overwrite: true,
      },
    },
  ],
  // Release publishing is performed offline/explicitly by release maintainers, never auto-wired.
  publishers: [],
};

export default config;
