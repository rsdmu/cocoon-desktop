/**
 * Electron Forge packaging configuration for Cocoon (macOS Apple Silicon + staged resources).
 * Windows NSIS installers are built reproducibly via electron-builder.nsis.yml.
 *
 * Strictly offline-first: zero upstream Goose updater, zero telemetry hooks,
 * zero external runtime downloads.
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

function resolveExtraResources(): string[] {
  const stagedNames = [
    "bin",
    "models",
    "tessdata",
    "examples",
    "adapters",
    "NOTICE",
    "LICENSE",
  ];

  const resolved: string[] = [];
  for (const name of stagedNames) {
    const stagedPath = path.join(stageDir, name);
    if (fs.existsSync(stagedPath)) {
      resolved.push(stagedPath);
      continue;
    }

    // Fallback to workspace assets for local packaging verification
    if (name === "tessdata") {
      resolved.push(path.join(__dirname, "assets", "tessdata"));
    } else if (name === "examples") {
      resolved.push(path.join(repoRoot, "examples"));
    } else if (name === "LICENSE") {
      resolved.push(path.join(repoRoot, "LICENSE"));
    } else if (name === "NOTICE" && fs.existsSync(path.join(repoRoot, "NOTICE"))) {
      resolved.push(path.join(repoRoot, "NOTICE"));
    } else {
      resolved.push(stagedPath);
    }
  }
  return resolved;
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
