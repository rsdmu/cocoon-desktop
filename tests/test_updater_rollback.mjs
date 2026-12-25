import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { AdapterBridge } from "../packages/desktop/dist/main/adapterBridge.js";
import { resolveRuntimePaths } from "../packages/desktop/dist/main/runtimePaths.js";
import { CocoonUpdater } from "../packages/desktop/dist/main/updater.js";

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function snapshotDirBytes(rootDir) {
  const out = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(rootDir, full).split(path.sep).join("/");
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) out.set(rel, fs.readFileSync(full));
    }
  };
  walk(rootDir);
  return out;
}

function makeReleaseManifest({ version, platform, tier, sha256, schemaVersion = 1 }) {
  return {
    schemaVersion,
    product: "Cocoon",
    version,
    platforms: {
      [platform]: { labelEn: platform },
    },
    tiers: [
      {
        id: tier,
        artifacts: {
          [platform]: {
            filename: `Cocoon-${tier}-${platform}.json`,
            sha256,
            format: "cocoon-bundle-v1",
          },
        },
      },
    ],
  };
}

describe("CocoonUpdater — offline-by-default verification, staging, and atomic rollback", () => {
  let rootDir;

  before(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-updater-test-"));
  });

  after(() => {
    if (rootDir) fs.rmSync(rootDir, { recursive: true, force: true });
  });

  function setupInstallFixture(name) {
    const base = path.join(rootDir, name);
    const dataDir = path.join(base, "state");
    const installDir = path.join(base, "install");
    const downloadsDir = path.join(base, "downloads");
    fs.mkdirSync(path.join(installDir, "app"), { recursive: true });
    fs.mkdirSync(path.join(installDir, "bin"), { recursive: true });
    fs.mkdirSync(downloadsDir, { recursive: true });

    fs.writeFileSync(path.join(installDir, "version.txt"), "0.1.0\n", "utf-8");
    fs.writeFileSync(path.join(installDir, "app", "main.js"), "export const VERSION = '0.1.0';\n", "utf-8");
    fs.writeFileSync(path.join(installDir, "bin", "payload.bin"), Buffer.from([0x00, 0x11, 0x22, 0xfe, 0xff]));
    fs.writeFileSync(path.join(installDir, "legacy-only.txt"), "only in 0.1.0\n", "utf-8");

    const v2Bundle = {
      format: "cocoon-bundle-v1",
      files: {
        "version.txt": "0.2.0\n",
        "app/main.js": "export const VERSION = '0.2.0';\n",
        "bin/payload.bin": { content: Buffer.from([0xaa, 0xbb, 0xcc, 0xdd]).toString("base64"), encoding: "base64" },
        "new-in-v2.txt": "introduced in 0.2.0\n",
      },
    };
    const artifactPath = path.join(downloadsDir, "cocoon-0.2.0-bundle.json");
    fs.writeFileSync(artifactPath, JSON.stringify(v2Bundle, null, 2), "utf-8");
    const artifactSha256 = sha256File(artifactPath);

    const manifestPath = path.join(downloadsDir, "release-manifest.json");
    fs.writeFileSync(
      manifestPath,
      JSON.stringify(
        makeReleaseManifest({
          version: "0.2.0",
          platform: "macos-arm64",
          tier: "small",
          sha256: artifactSha256,
        }),
        null,
        2,
      ),
      "utf-8",
    );

    return { dataDir, installDir, downloadsDir, artifactPath, artifactSha256, manifestPath };
  }

  it("stays strictly disabled offline by default and refuses checks/staging until opted in", () => {
    const fx = setupInstallFixture("disabled-default");
    const beforeSnap = snapshotDirBytes(fx.installDir);
    const updater = new CocoonUpdater(fx.dataDir, "0.1.0");

    assert.equal(updater.getStatus().optInEnabled, false);

    const check = updater.verifyLocalManifest(fx.manifestPath);
    assert.equal(check.checked, false);
    assert.equal(check.updateAvailable, false);
    assert.match(check.reason, /offline/i);

    const staged = updater.stageVerifiedUpdate({
      manifestPath: fx.manifestPath,
      artifactPath: fx.artifactPath,
      targetInstallDir: fx.installDir,
      platform: "macos-arm64",
      tier: "small",
    });
    assert.equal(staged.ok, false);
    assert.equal(staged.staged, false);
    assert.match(staged.reason, /offline|disabled/i);

    // Target install dir must be completely untouched
    const afterSnap = snapshotDirBytes(fx.installDir);
    assert.deepEqual([...afterSnap.keys()], [...beforeSnap.keys()]);
    for (const [k, buf] of beforeSnap.entries()) {
      assert.equal(Buffer.compare(buf, afterSnap.get(k)), 0);
    }
    assert.equal(updater.getStatus().rollbackHistory.length, 0);
  });

  it("rejects tampered SHA-256 update artifact without touching target install directory", () => {
    const fx = setupInstallFixture("tampered-sha");
    const beforeSnap = snapshotDirBytes(fx.installDir);
    const updater = new CocoonUpdater(fx.dataDir, "0.1.0");
    updater.setOptIn(true);

    // Corrupt a single byte in the artifact after manifest generation
    const tamperedPath = path.join(fx.downloadsDir, "tampered-bundle.json");
    const origContent = fs.readFileSync(fx.artifactPath, "utf-8");
    fs.writeFileSync(tamperedPath, origContent.replace("0.2.0", "0.2.9"), "utf-8");

    const res = updater.stageVerifiedUpdate({
      manifestPath: fx.manifestPath,
      artifactPath: tamperedPath,
      targetInstallDir: fx.installDir,
      platform: "macos-arm64",
      tier: "small",
    });
    assert.equal(res.ok, false);
    assert.equal(res.staged, false);
    assert.match(res.reason, /SHA-256 mismatch/i);

    const afterSnap = snapshotDirBytes(fx.installDir);
    assert.deepEqual([...afterSnap.keys()], [...beforeSnap.keys()]);
    for (const [k, buf] of beforeSnap.entries()) {
      assert.equal(Buffer.compare(buf, afterSnap.get(k)), 0);
    }
    assert.equal(updater.getStatus().rollbackHistory.length, 0);
  });

  it("rejects wrong platform, wrong tier, and unsupported schemaVersion manifests without touching target dir", () => {
    const fx = setupInstallFixture("wrong-platform-tier");
    const beforeSnap = snapshotDirBytes(fx.installDir);
    const updater = new CocoonUpdater(fx.dataDir, "0.1.0");
    updater.setOptIn(true);

    const wrongPlatform = updater.stageVerifiedUpdate({
      manifestPath: fx.manifestPath,
      artifactPath: fx.artifactPath,
      targetInstallDir: fx.installDir,
      platform: "windows-x64",
      tier: "small",
    });
    assert.equal(wrongPlatform.ok, false);
    assert.match(wrongPlatform.reason, /platform/i);

    const wrongTier = updater.stageVerifiedUpdate({
      manifestPath: fx.manifestPath,
      artifactPath: fx.artifactPath,
      targetInstallDir: fx.installDir,
      platform: "macos-arm64",
      tier: "large",
    });
    assert.equal(wrongTier.ok, false);
    assert.match(wrongTier.reason, /tier/i);

    const badSchemaPath = path.join(fx.downloadsDir, "bad-schema.json");
    fs.writeFileSync(
      badSchemaPath,
      JSON.stringify(
        makeReleaseManifest({
          version: "0.2.0",
          platform: "macos-arm64",
          tier: "small",
          sha256: fx.artifactSha256,
          schemaVersion: 99,
        }),
      ),
      "utf-8",
    );
    const wrongSchema = updater.stageVerifiedUpdate({
      manifestPath: badSchemaPath,
      artifactPath: fx.artifactPath,
      targetInstallDir: fx.installDir,
      platform: "macos-arm64",
      tier: "small",
    });
    assert.equal(wrongSchema.ok, false);
    assert.match(wrongSchema.reason, /schemaVersion/i);

    const afterSnap = snapshotDirBytes(fx.installDir);
    assert.deepEqual([...afterSnap.keys()], [...beforeSnap.keys()]);
    for (const [k, buf] of beforeSnap.entries()) {
      assert.equal(Buffer.compare(buf, afterSnap.get(k)), 0);
    }
  });

  it("stages verified update atomically and rolls back byte-identical previous version files", () => {
    const fx = setupInstallFixture("full-stage-rollback");
    const originalSnap = snapshotDirBytes(fx.installDir);
    const updater = new CocoonUpdater(fx.dataDir, "0.1.0");
    updater.setOptIn(true);

    const staged = updater.stageVerifiedUpdate({
      manifestPath: fx.manifestPath,
      artifactPath: fx.artifactPath,
      targetInstallDir: fx.installDir,
      platform: "macos-arm64",
      tier: "small",
    });
    assert.equal(staged.ok, true, staged.reason);
    assert.equal(staged.staged, true);
    assert.equal(staged.previousVersion, "0.1.0");
    assert.equal(staged.targetVersion, "0.2.0");
    assert.equal(staged.artifactSha256, fx.artifactSha256);
    assert.ok(staged.backupDir && fs.existsSync(staged.backupDir));
    assert.ok(staged.backupDir.startsWith(path.join(fx.dataDir, "rollback")));

    // Verify new v0.2.0 files are active in targetInstallDir
    assert.equal(fs.readFileSync(path.join(fx.installDir, "version.txt"), "utf-8"), "0.2.0\n");
    assert.equal(
      fs.readFileSync(path.join(fx.installDir, "app", "main.js"), "utf-8"),
      "export const VERSION = '0.2.0';\n",
    );
    assert.equal(
      Buffer.compare(
        fs.readFileSync(path.join(fx.installDir, "bin", "payload.bin")),
        Buffer.from([0xaa, 0xbb, 0xcc, 0xdd]),
      ),
      0,
    );
    assert.equal(fs.existsSync(path.join(fx.installDir, "new-in-v2.txt")), true);
    assert.equal(fs.existsSync(path.join(fx.installDir, "legacy-only.txt")), false);

    // Reload updater from disk to ensure RollbackRecord persisted cleanly
    const reloadedUpdater = new CocoonUpdater(fx.dataDir, "0.2.0");
    const history = reloadedUpdater.getStatus().rollbackHistory;
    assert.equal(history.length, 1);
    assert.equal(history[0].previousVersion, "0.1.0");
    assert.equal(history[0].targetVersion, "0.2.0");
    assert.equal(history[0].artifactSha256, fx.artifactSha256);
    assert.equal(history[0].backupDir, staged.backupDir);

    // Perform atomic rollback and verify byte-identical restoration
    const rolledBack = reloadedUpdater.rollbackLastUpdate(fx.installDir);
    assert.equal(rolledBack.ok, true, rolledBack.reason);
    assert.equal(rolledBack.restored, true);
    assert.equal(rolledBack.restoredVersion, "0.1.0");
    assert.equal(rolledBack.fromVersion, "0.2.0");
    assert.equal(rolledBack.verifiedFiles, originalSnap.size);

    const restoredSnap = snapshotDirBytes(fx.installDir);
    assert.deepEqual([...restoredSnap.keys()], [...originalSnap.keys()]);
    for (const [relPath, origBytes] of originalSnap.entries()) {
      assert.equal(
        Buffer.compare(origBytes, restoredSnap.get(relPath)),
        0,
        `Restored file ${relPath} must be byte-identical to v0.1.0`,
      );
    }
    assert.equal(fs.existsSync(path.join(fx.installDir, "new-in-v2.txt")), false);

    // Calling rollback again when already rolled back fails cleanly
    const secondRollback = reloadedUpdater.rollbackLastUpdate(fx.installDir);
    assert.equal(secondRollback.ok, false);
    assert.equal(secondRollback.restored, false);
  });

  it("stages a raw binary artifact with flat manifest and rolls back cleanly", () => {
    const fx = setupInstallFixture("raw-binary-artifact");
    const originalSnap = snapshotDirBytes(fx.installDir);
    const updater = new CocoonUpdater(fx.dataDir, "0.1.0");
    updater.setOptIn(true);

    const rawBytes = Buffer.from("COCOON-BINARY-INSTALLER-PAYLOAD-0.3.0\0\x01\x02\x03", "binary");
    const binPath = path.join(fx.downloadsDir, "Cocoon-small-macos-arm64.dmg");
    fs.writeFileSync(binPath, rawBytes);
    const binSha = sha256File(binPath);

    const flatManifest = path.join(fx.downloadsDir, "flat-manifest.json");
    fs.writeFileSync(
      flatManifest,
      JSON.stringify({
        schemaVersion: 1,
        version: "0.3.0",
        platform: "macos-arm64",
        tier: "small",
        sha256: binSha,
      }),
      "utf-8",
    );

    const staged = updater.stageVerifiedUpdate({
      manifestPath: flatManifest,
      artifactPath: binPath,
      targetInstallDir: fx.installDir,
      platform: "macos-arm64",
      tier: "small",
    });
    assert.equal(staged.ok, true, staged.reason);
    assert.equal(staged.targetVersion, "0.3.0");
    assert.equal(
      Buffer.compare(fs.readFileSync(path.join(fx.installDir, "Cocoon-small-macos-arm64.dmg")), rawBytes),
      0,
    );
    const meta = JSON.parse(fs.readFileSync(path.join(fx.installDir, "staged-manifest.json"), "utf-8"));
    assert.equal(meta.version, "0.3.0");
    assert.equal(meta.artifactSha256, binSha);

    // Another folder never receives this backup.
    const elsewhere = path.join(path.dirname(fx.installDir), "elsewhere");
    assert.equal(updater.rollbackLastUpdate(elsewhere).ok, false);
    assert.equal(fs.existsSync(elsewhere), false);

    const rolledBack = updater.rollbackLastUpdate(fx.installDir);
    assert.equal(rolledBack.ok, true, rolledBack.reason);
    const restoredSnap = snapshotDirBytes(fx.installDir);
    assert.deepEqual([...restoredSnap.keys()], [...originalSnap.keys()]);
    for (const [relPath, origBytes] of originalSnap.entries()) {
      assert.equal(Buffer.compare(origBytes, restoredSnap.get(relPath)), 0);
    }
  });
});

describe("AdapterBridge relocatable bundled runtime detection", () => {
  let rootDir;

  before(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-runtime-test-"));
  });

  after(() => {
    if (rootDir) fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it("detects packaged bundled python_env and tesseract binaries, passes COCOON_TESSERACT_BIN, and prepends binDir to PATH", async () => {
    const dataDir = path.join(rootDir, "data");
    const resourcesDir = path.join(rootDir, "resources");
    const isWin = process.platform === "win32";
    const pyPath = isWin
      ? path.join(resourcesDir, "python_env", "python.exe")
      : path.join(resourcesDir, "python_env", "bin", "python3");
    const tessPath = isWin
      ? path.join(resourcesDir, "bin", "tesseract.exe")
      : path.join(resourcesDir, "bin", "tesseract");

    fs.mkdirSync(path.join(resourcesDir, "examples"), { recursive: true });
    fs.mkdirSync(path.dirname(pyPath), { recursive: true });
    fs.mkdirSync(path.dirname(tessPath), { recursive: true });
    fs.writeFileSync(
      pyPath,
      "#!/bin/sh\nprintf '{\"ok\":true,\"result\":{\"path\":\"%s\",\"tess\":\"%s\",\"nousersite\":\"%s\"}}\\n' \"$PATH\" \"$COCOON_TESSERACT_BIN\" \"$PYTHONNOUSERSITE\"\n",
      { mode: 0o755 },
    );
    fs.writeFileSync(tessPath, "#!/bin/sh\necho tesseract-stub\n", { mode: 0o755 });

    const paths = resolveRuntimePaths(dataDir, resourcesDir);
    assert.equal(paths.pythonBin, pyPath);
    assert.equal(paths.tesseractBin, tessPath);
    assert.equal(paths.binDir, path.join(resourcesDir, "bin"));

    if (!isWin) {
      const prevPath = process.env.PATH;
      const prevPy = process.env.COCOON_PYTHON_BIN;
      const prevTess = process.env.COCOON_TESSERACT_BIN;
      try {
        process.env.PATH = "/usr/bin:/bin";
        delete process.env.COCOON_PYTHON_BIN;
        delete process.env.COCOON_TESSERACT_BIN;

        const bridge = new AdapterBridge(paths);
        const out = await bridge.runPythonAdapter("test-bundled-py", "policy_list_grants", {});
        assert.equal(out.ok, true, out.stderr);
        assert.equal(out.json?.result?.tess, tessPath);
        assert.equal(out.json?.result?.nousersite, "1");
        assert.ok(
          String(out.json?.result?.path || "").startsWith(`${path.join(resourcesDir, "bin")}${path.delimiter}`),
          `Expected binDir prepended to PATH, got: ${out.json?.result?.path}`,
        );

        // Verify COCOON_PYTHON_BIN override takes precedence over bundled pythonBin
        const overridePy = path.join(rootDir, "override-python.sh");
        fs.writeFileSync(
          overridePy,
          "#!/bin/sh\nprintf '{\"ok\":true,\"result\":{\"source\":\"override\"}}\\n'\n",
          { mode: 0o755 },
        );
        process.env.COCOON_PYTHON_BIN = overridePy;
        const overrideOut = await bridge.runPythonAdapter("test-override-py", "policy_list_grants", {});
        assert.equal(overrideOut.ok, true, overrideOut.stderr);
        assert.equal(overrideOut.json?.result?.source, "override");
      } finally {
        if (prevPath === undefined) delete process.env.PATH;
        else process.env.PATH = prevPath;
        if (prevPy === undefined) delete process.env.COCOON_PYTHON_BIN;
        else process.env.COCOON_PYTHON_BIN = prevPy;
        if (prevTess === undefined) delete process.env.COCOON_TESSERACT_BIN;
        else process.env.COCOON_TESSERACT_BIN = prevTess;
      }
    }
  });
});
