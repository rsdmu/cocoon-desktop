import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  ChecksumMismatchError,
  ManifestValidationError,
  ModelRegistryStore,
  ModelRollbackError,
  bytesKept,
  downloadVariant,
  downloadVerifiedFile,
  failureOf,
  loadModelManifest,
  mergeCustomManifest,
  verifyFileSha256,
} from "../packages/model-manager/dist/index.js";
import { MODEL_TIERS } from "../packages/shared/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REAL_MANIFEST_PATH = path.resolve(__dirname, "..", "manifests", "models.v1.json");

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function makePayload(seedText, sizeBytes) {
  const chunk = Buffer.from(seedText, "utf-8");
  const repeats = Math.ceil(sizeBytes / chunk.length);
  return Buffer.concat(Array.from({ length: repeats }, () => chunk)).subarray(0, sizeBytes);
}

/**
 * Local in-process HTTP server with full HTTP Range (206 Partial Content) support
 * and request tracking so all download tests run 100% offline.
 */
function startRangeHttpServer(routes) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const urlPath = req.url ?? "/";
    requests.push({ url: urlPath, range: req.headers.range ?? null });

    const entry = routes.get(urlPath);
    if (!entry) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const body = typeof entry === "function" ? entry(req) : entry;
    const rangeHeader = req.headers.range;
    if (rangeHeader && /^bytes=\d+-\d*$/.test(rangeHeader)) {
      const match = rangeHeader.match(/^bytes=(\d+)-(\d*)$/);
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), body.length - 1) : body.length - 1;
      if (start >= body.length || start > end) {
        res.writeHead(416, { "Content-Range": `bytes */${body.length}` });
        res.end();
        return;
      }
      const slice = body.subarray(start, end + 1);
      res.writeHead(206, {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(slice.length),
        "Content-Range": `bytes ${start}-${end}/${body.length}`,
        "Accept-Ranges": "bytes",
      });
      res.end(slice);
      return;
    }

    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(body.length),
      "Accept-Ranges": "bytes",
    });
    res.end(body);
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`,
        requests,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

describe("Manifest loading, validation, and independent manifest overrides", () => {
  let tmpDir;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-manifest-test-"));
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("loads and validates the real manifests/models.v1.json catalog", () => {
    const manifestDefault = loadModelManifest();
    const manifestExplicit = loadModelManifest(REAL_MANIFEST_PATH);

    assert.equal(manifestDefault.manifestVersion, manifestExplicit.manifestVersion);
    assert.equal(manifestExplicit.schemaVersion, "1.0.0");
    assert.equal(manifestExplicit.tiers.small.modelFamily, "nanbeige4.3-3b");
    assert.equal(manifestExplicit.tiers.medium.modelFamily, "inkling-2-mini");
    assert.equal(manifestExplicit.tiers.large.modelFamily, "qwen4-35b-a3b");
    assert.equal(manifestExplicit.tiers.large.supportsLazyPleSsd, true);

    const qwenDefault = manifestExplicit.tiers.large.variants.find(
      (v) => v.id === manifestExplicit.tiers.large.defaultVariantId,
    );
    assert.ok(qwenDefault);
    assert.equal(qwenDefault.files.length, 2);
    assert.equal(qwenDefault.files[0].role, "model");
    assert.equal(qwenDefault.files[1].role, "ple_ssd");
    assert.equal(qwenDefault.files[1].lazyMmapSsd, true);
  });

  it("rejects tampered manifests with bad SHA-256, non-permissive license, broken variant ref, or path traversal", () => {
    const baseRaw = JSON.parse(fs.readFileSync(REAL_MANIFEST_PATH, "utf-8"));

    const cases = [
      {
        name: "bad-sha256",
        mutate: (m) => {
          m.tiers.small.variants[0].files[0].sha256 = "not-a-valid-sha256";
        },
        pattern: /64-character hexadecimal SHA-256/i,
      },
      {
        name: "non-permissive-license",
        mutate: (m) => {
          m.tiers.medium.license = "GPL-3.0";
        },
        pattern: /permissive open-source license/i,
      },
      {
        name: "missing-default-variant",
        mutate: (m) => {
          m.tiers.small.defaultVariantId = "nonexistent_quant";
        },
        pattern: /does not match any variant/i,
      },
      {
        name: "unsafe-filename",
        mutate: (m) => {
          m.tiers.small.variants[0].files[0].filename = "../escape.gguf";
        },
        pattern: /unsafe path characters/i,
      },
      {
        name: "unsupported-schema",
        mutate: (m) => {
          m.schemaVersion = "2.0.0";
        },
        pattern: /Unsupported schemaVersion/i,
      },
      {
        name: "two-trainings",
        mutate: (m) => {
          const [file] = m.tiers.small.variants[0].files;
          for (const n of [1, 2]) m.tiers.small.variants[0].files.push({ ...file, role: "tuning", filename: `learned-${n}.gguf` });
        },
        pattern: /one file with role "tuning"/,
      },
    ];

    for (const tc of cases) {
      const copy = structuredClone(baseRaw);
      tc.mutate(copy);
      const badPath = path.join(tmpDir, `${tc.name}.json`);
      fs.writeFileSync(badPath, JSON.stringify(copy, null, 2), "utf-8");
      assert.throws(
        () => loadModelManifest(badPath),
        (err) => err instanceof ManifestValidationError && tc.pattern.test(err.message),
        `Expected ManifestValidationError for case "${tc.name}"`,
      );
    }
  });

  it("merges custom manifest overrides with newer manifestVersion and fine-tuned checkpoints without mutating base", () => {
    const base = loadModelManifest(REAL_MANIFEST_PATH);
    const sampleHash = sha256(Buffer.from("cocoon-ft-v1"));
    const overridePath = path.join(tmpDir, "override.v2.json");
    fs.writeFileSync(
      overridePath,
      JSON.stringify(
        {
          manifestVersion: "2027.01.15-v2",
          releasedAt: "2027-01-15T00:00:00Z",
          fineTunedCheckpoints: [
            {
              id: "cocoon-office-small-ft-v1",
              name: "Cocoon Office Small Fine-Tune v1",
              tier: "small",
              baseModel: "Nanbeige/Nanbeige4.3-3B",
              modelFamily: "nanbeige4.3-3b",
              adapterId: "nanbeige-4.3",
              license: "Apache-2.0",
              quantization: "Q4_K_M",
              checkpointVersion: "1.0.0",
              minSystemRamGb: 8,
              estimatedRuntimeRamGb: 4.3,
              files: [
                {
                  role: "model",
                  filename: "cocoon-office-small-ft-v1.gguf",
                  url: "https://example.invalid/cocoon-office-small-ft-v1.gguf",
                  sizeBytes: 12,
                  sha256: sampleHash,
                },
              ],
            },
          ],
        },
        null,
        2,
      ),
      "utf-8",
    );

    const merged = mergeCustomManifest(base, overridePath);
    assert.equal(merged.manifestVersion, "2027.01.15-v2");
    assert.equal(merged.fineTunedCheckpoints.length, 1);
    assert.equal(merged.fineTunedCheckpoints[0].id, "cocoon-office-small-ft-v1");
    assert.equal(base.fineTunedCheckpoints.length, 0, "base manifest must not be mutated");

    const badOverridePath = path.join(tmpDir, "bad-override.json");
    fs.writeFileSync(
      badOverridePath,
      JSON.stringify({
        fineTunedCheckpoints: [
          {
            id: "bad-license-ft",
            name: "Bad License Checkpoint",
            tier: "small",
            baseModel: "Test/Base",
            modelFamily: "nanbeige4.3-3b",
            adapterId: "nanbeige-4.3",
            license: "Proprietary-NC",
            quantization: "Q4_K_M",
            checkpointVersion: "1.0.0",
            minSystemRamGb: 8,
            estimatedRuntimeRamGb: 4.3,
            files: [
              {
                role: "model",
                filename: "bad.gguf",
                url: "https://example.invalid/bad.gguf",
                sizeBytes: 12,
                sha256: sampleHash,
              },
            ],
          },
        ],
      }),
      "utf-8",
    );
    assert.throws(
      () => mergeCustomManifest(base, badOverridePath),
      ManifestValidationError,
    );
  });
});

describe("Downloader — HTTP Range resume, file://, multi-shard PLE atomicity, and tamper rejection", () => {
  let tmpDir;
  let httpServer;
  const modelShardBytes = makePayload("COCOON-QWEN4-MODEL-SHARD-", 4096);
  const pleShardBytes = makePayload("COCOON-QWEN4-PLE-SSD-SHARD-", 6144);
  const tamperedShardBytes = makePayload("TAMPERED-CORRUPTED-PAYLOAD-", 6144);

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-dl-test-"));
    const routes = new Map([
      ["/model-shard.gguf", modelShardBytes],
      ["/ple-shard.gguf", pleShardBytes],
      ["/tampered-ple.gguf", tamperedShardBytes],
    ]);
    httpServer = await startRangeHttpServer(routes);
  });

  after(async () => {
    if (httpServer) {
      await httpServer.close();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("supports HTTP Range resume on an interrupted .part file and verifies SHA-256 atomically", async () => {
    const destDir = path.join(tmpDir, "resume-test");
    fs.mkdirSync(destDir, { recursive: true });

    const filename = "resumable-model.gguf";
    const partPath = path.join(destDir, `${filename}.part`);
    const prefixLen = 1500;
    fs.writeFileSync(partPath, modelShardBytes.subarray(0, prefixLen));

    const progressEvents = [];
    const reqCountBefore = httpServer.requests.length;

    const installed = await downloadVerifiedFile(
      {
        role: "model",
        filename,
        url: `${httpServer.baseUrl}/model-shard.gguf`,
        sizeBytes: modelShardBytes.length,
        sha256: sha256(modelShardBytes),
      },
      destDir,
      {
        onProgress: (evt) => progressEvents.push(evt),
      },
    );

    const req = httpServer.requests[reqCountBefore];
    assert.equal(req.range, `bytes=${prefixLen}-`, "Downloader must send HTTP Range header");
    assert.ok(
      progressEvents.some((e) => e.phase === "downloading" && e.resumedFromBytes === prefixLen),
      "Progress must report resumed byte offset",
    );
    assert.ok(progressEvents.some((e) => e.phase === "verifying"));
    assert.ok(progressEvents.some((e) => e.phase === "complete"));
    assert.equal(fs.existsSync(partPath), false, ".part file must be atomically renamed");
    assert.equal(installed.sizeBytes, modelShardBytes.length);
    assert.equal(await verifyFileSha256(installed.path, sha256(modelShardBytes)), true);
  });

  it("supports local file:// downloads with streaming SHA-256 verification", async () => {
    const srcPath = path.join(tmpDir, "local-source.gguf");
    const destDir = path.join(tmpDir, "file-url-dest");
    fs.writeFileSync(srcPath, modelShardBytes);

    const installed = await downloadVerifiedFile(
      {
        role: "model",
        filename: "copied-local.gguf",
        url: pathToFileURL(srcPath).toString(),
        sizeBytes: modelShardBytes.length,
        sha256: sha256(modelShardBytes),
      },
      destDir,
    );

    assert.equal(await verifyFileSha256(installed.path, sha256(modelShardBytes)), true);
  });

  it("downloads and verifies multi-shard (model + ple_ssd) variants atomically and skips re-download when verified", async () => {
    const modelsDir = path.join(tmpDir, "multi-shard-ok");
    const variant = {
      id: "gsq_rco_iq3_xxs",
      quantization: "GSQ-RCO IQ3_XXS",
      precisionRank: 1,
      minSystemRamGb: 24,
      estimatedRuntimeRamGb: 17.5,
      requiresSsdForLazyPle: true,
      repo: "ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF",
      revision: "5ad37d0645bfce69cab202c1077fad1243e25bed",
      files: [
        {
          role: "model",
          filename: "Qwen4-model.gguf",
          url: `${httpServer.baseUrl}/model-shard.gguf`,
          sizeBytes: modelShardBytes.length,
          sha256: sha256(modelShardBytes),
        },
        {
          role: "ple_ssd",
          filename: "Qwen4-ple-ngram.gguf",
          url: `${httpServer.baseUrl}/ple-shard.gguf`,
          sizeBytes: pleShardBytes.length,
          sha256: sha256(pleShardBytes),
          lazyMmapSsd: true,
        },
      ],
    };

    const installed = await downloadVariant(variant, modelsDir);
    assert.equal(installed.length, 2);
    assert.equal(installed[0].role, "model");
    assert.equal(installed[1].role, "ple_ssd");
    assert.equal(installed[1].lazyMmapSsd, true);
    assert.equal(await verifyFileSha256(installed[0].path, sha256(modelShardBytes)), true);
    assert.equal(await verifyFileSha256(installed[1].path, sha256(pleShardBytes)), true);
    assert.equal(fs.existsSync(path.join(modelsDir, ".staging")), false);

    const reqCountBefore = httpServer.requests.length;
    const cached = await downloadVariant(variant, modelsDir);
    assert.equal(cached.length, 2);
    assert.equal(
      httpServer.requests.length,
      reqCountBefore,
      "Already-verified shards must be reused without extra HTTP requests",
    );
  });

  it("rejects corrupted SHA-256 download, deletes tampered .part, and never touches active files or commits partial multi-shard sets", async () => {
    const activeDir = path.join(tmpDir, "active-protected");
    fs.mkdirSync(activeDir, { recursive: true });
    const activePath = path.join(activeDir, "active-model.gguf");
    fs.writeFileSync(activePath, modelShardBytes);
    const originalActiveSha = sha256(modelShardBytes);

    await assert.rejects(
      () =>
        downloadVerifiedFile(
          {
            role: "model",
            filename: "active-model.gguf",
            url: `${httpServer.baseUrl}/tampered-ple.gguf`,
            sizeBytes: pleShardBytes.length,
            sha256: sha256(pleShardBytes),
          },
          activeDir,
          { forceRedownload: true },
        ),
      (err) => err instanceof ChecksumMismatchError,
    );

    assert.equal(fs.existsSync(`${activePath}.part`), false, "Tampered .part must be deleted");
    assert.equal(
      await verifyFileSha256(activePath, originalActiveSha),
      true,
      "Existing active model file must remain byte-for-byte untouched",
    );

    const multiFailDir = path.join(tmpDir, "multi-shard-tampered");
    const badVariant = {
      id: "tampered_qwen",
      quantization: "GSQ-RCO IQ3_XXS",
      precisionRank: 1,
      minSystemRamGb: 24,
      estimatedRuntimeRamGb: 17.5,
      requiresSsdForLazyPle: true,
      repo: "Test/Qwen4",
      revision: "deadbeef1234",
      files: [
        {
          role: "model",
          filename: "shard1-valid.gguf",
          url: `${httpServer.baseUrl}/model-shard.gguf`,
          sizeBytes: modelShardBytes.length,
          sha256: sha256(modelShardBytes),
        },
        {
          role: "ple_ssd",
          filename: "shard2-tampered.gguf",
          url: `${httpServer.baseUrl}/tampered-ple.gguf`,
          sizeBytes: pleShardBytes.length,
          sha256: sha256(pleShardBytes),
          lazyMmapSsd: true,
        },
      ],
    };

    await assert.rejects(
      () => downloadVariant(badVariant, multiFailDir),
      (err) => err instanceof ChecksumMismatchError,
    );

    assert.equal(
      fs.existsSync(path.join(multiFailDir, "shard1-valid.gguf")),
      false,
      "Shard 1 must NOT be committed into modelsDir when shard 2 fails verification",
    );
    assert.equal(
      fs.existsSync(path.join(multiFailDir, "shard2-tampered.gguf")),
      false,
    );
  });
});

describe("ModelRegistryStore — atomic activation, independent fine-tuned checkpoints, and verified rollback", () => {
  let tmpDir;
  let modelsDir;
  let stateDir;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-registry-test-"));
    modelsDir = path.join(tmpDir, "models");
    stateDir = path.join(tmpDir, "state");
    fs.mkdirSync(modelsDir, { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function writeModelFixture(filename, content) {
    const filePath = path.join(modelsDir, filename);
    const buf = Buffer.from(content, "utf-8");
    fs.writeFileSync(filePath, buf);
    return {
      filePath,
      sizeBytes: buf.length,
      sha256: sha256(buf),
    };
  }

  it("activates variants atomically, registers fine-tuned checkpoints independently, and rolls back with on-disk SHA-256 verification", async () => {
    const registry = new ModelRegistryStore(stateDir);

    const v1File = writeModelFixture("Nanbeige4.3-3B-Q4_K_M.gguf", "nanbeige-q4-v1-bytes");
    const v1Spec = {
      id: "q4_k_m",
      quantization: "Q4_K_M",
      precisionRank: 1,
      minSystemRamGb: 8,
      estimatedRuntimeRamGb: 4.2,
      repo: "Nanbeige/Nanbeige4.3-3B-GGUF",
      revision: "rev1",
      files: [
        {
          role: "model",
          filename: "Nanbeige4.3-3B-Q4_K_M.gguf",
          url: pathToFileURL(v1File.filePath).toString(),
          sizeBytes: v1File.sizeBytes,
          sha256: v1File.sha256,
        },
      ],
    };

    const activeV1 = await registry.activateVariant(
      "small",
      v1Spec,
      [
        {
          role: "model",
          filename: "Nanbeige4.3-3B-Q4_K_M.gguf",
          path: v1File.filePath,
          sizeBytes: v1File.sizeBytes,
          sha256: v1File.sha256,
        },
      ],
      "2026.12.13-v1",
      {
        modelFamily: "nanbeige4.3-3b",
        baseModel: "Nanbeige/Nanbeige4.3-3B",
        adapterId: "nanbeige-4.3",
        license: "Apache-2.0",
      },
    );

    assert.equal(activeV1.variantId, "q4_k_m");
    assert.equal(fs.existsSync(path.join(stateDir, "active-models.json")), true);
    assert.equal(registry.getRollbackStack("small").length, 0);

    const v2File = writeModelFixture("Nanbeige4.3-3B-Q6_K.gguf", "nanbeige-q6-v2-bytes");
    const v2Spec = {
      ...v1Spec,
      id: "q6_k",
      quantization: "Q6_K",
      precisionRank: 2,
      minSystemRamGb: 12,
      estimatedRuntimeRamGb: 5.4,
      files: [
        {
          role: "model",
          filename: "Nanbeige4.3-3B-Q6_K.gguf",
          url: pathToFileURL(v2File.filePath).toString(),
          sizeBytes: v2File.sizeBytes,
          sha256: v2File.sha256,
        },
      ],
    };

    await registry.activateVariant(
      "small",
      v2Spec,
      [
        {
          role: "model",
          filename: "Nanbeige4.3-3B-Q6_K.gguf",
          path: v2File.filePath,
          sizeBytes: v2File.sizeBytes,
          sha256: v2File.sha256,
        },
      ],
      "2026.12.20-v2",
      {
        modelFamily: "nanbeige4.3-3b",
        baseModel: "Nanbeige/Nanbeige4.3-3B",
        adapterId: "nanbeige-4.3",
        license: "Apache-2.0",
      },
    );

    assert.equal(registry.getActiveModel("small")?.variantId, "q6_k");
    assert.equal(registry.getRollbackStack("small").length, 1);
    assert.equal(registry.getRollbackStack("small")[0].record.variantId, "q4_k_m");

    const ftFile = writeModelFixture("cocoon-custom-ft.gguf", "cocoon-fine-tuned-checkpoint-v1");
    const ftSpec = {
      id: "cocoon-small-ft-2027",
      name: "Cocoon Small Office Fine-Tune",
      tier: "small",
      baseModel: "Nanbeige/Nanbeige4.3-3B",
      modelFamily: "nanbeige4.3-3b",
      adapterId: "nanbeige-4.3",
      license: "Apache-2.0",
      quantization: "Q6_K",
      checkpointVersion: "2027.02.01-ft1",
      minSystemRamGb: 12,
      estimatedRuntimeRamGb: 5.4,
      files: [
        {
          role: "model",
          filename: "cocoon-custom-ft.gguf",
          url: pathToFileURL(ftFile.filePath).toString(),
          sizeBytes: ftFile.sizeBytes,
          sha256: ftFile.sha256,
        },
      ],
    };

    const ftRecord = await registry.registerFineTunedCheckpoint(ftSpec, [ftFile.filePath]);
    assert.equal(ftRecord.sourceKind, "fine_tuned_checkpoint");
    assert.equal(ftRecord.baseModel, "Nanbeige/Nanbeige4.3-3B");
    assert.equal(ftRecord.adapterId, "nanbeige-4.3");
    assert.equal(ftRecord.license, "Apache-2.0");
    assert.equal(ftRecord.checkpointId, "cocoon-small-ft-2027");
    assert.equal(registry.getActiveModel("small")?.variantId, "cocoon-small-ft-2027");
    assert.equal(registry.getRollbackStack("small").length, 2);

    const rb1 = await registry.rollbackTier("small");
    assert.equal(rb1.restored.variantId, "q6_k");
    assert.equal(rb1.rolledBackFrom?.variantId, "cocoon-small-ft-2027");
    assert.equal(rb1.verifiedFiles, 1);
    assert.equal(registry.getActiveModel("small")?.variantId, "q6_k");

    const rb2 = await registry.rollbackTier("small");
    assert.equal(rb2.restored.variantId, "q4_k_m");
    assert.equal(registry.getActiveModel("small")?.variantId, "q4_k_m");
    assert.equal(registry.getRollbackStack("small").length, 0);

    await assert.rejects(() => registry.rollbackTier("small"), ModelRollbackError);
  });

  it("refuses activation and rollback if any shard on disk is tampered or missing, and caps rollback stack at 10 entries", async () => {
    const isolatedStateDir = path.join(tmpDir, "state-safety");
    const registry = new ModelRegistryStore(isolatedStateDir);

    const files = [];
    for (let i = 0; i < 12; i += 1) {
      const f = writeModelFixture(`model-rev-${i}.gguf`, `revision-payload-${i}`);
      files.push(f);
      await registry.activateVariant(
        "medium",
        {
          id: `rev_${i}`,
          quantization: "GSQ-RCO Q2_K_XL",
          precisionRank: 1,
          minSystemRamGb: 16,
          estimatedRuntimeRamGb: 11.4,
          repo: "Test/Inkling",
          revision: `r${i}`,
          files: [
            {
              role: "model",
              filename: `model-rev-${i}.gguf`,
              url: pathToFileURL(f.filePath).toString(),
              sizeBytes: f.sizeBytes,
              sha256: f.sha256,
            },
          ],
        },
        [
          {
            role: "model",
            filename: `model-rev-${i}.gguf`,
            path: f.filePath,
            sizeBytes: f.sizeBytes,
            sha256: f.sha256,
          },
        ],
        `2027.01.${String(i + 1).padStart(2, "0")}`,
      );
    }

    assert.equal(registry.getActiveModel("medium")?.variantId, "rev_11");
    assert.equal(
      registry.getRollbackStack("medium").length,
      10,
      "Rollback stack must be capped at 10 entries",
    );
    assert.equal(registry.getRollbackStack("medium")[0].record.variantId, "rev_10");

    // Tamper with a candidate new model before activation: active pointer must NOT change.
    const badNewFile = writeModelFixture("bad-new.gguf", "actual-corrupted-bytes");
    await assert.rejects(
      () =>
        registry.activateVariant(
          "medium",
          {
            id: "bad_rev",
            quantization: "GSQ-RCO Q2_K_XL",
            precisionRank: 1,
            minSystemRamGb: 16,
            estimatedRuntimeRamGb: 11.4,
            repo: "Test/Inkling",
            revision: "bad",
            files: [
              {
                role: "model",
                filename: "bad-new.gguf",
                url: pathToFileURL(badNewFile.filePath).toString(),
                sizeBytes: badNewFile.sizeBytes,
                sha256: sha256(Buffer.from("different-expected-bytes")),
              },
            ],
          },
          [
            {
              role: "model",
              filename: "bad-new.gguf",
              path: badNewFile.filePath,
              sizeBytes: badNewFile.sizeBytes,
              sha256: badNewFile.sha256,
            },
          ],
          "2027.02.01",
        ),
      ChecksumMismatchError,
    );
    assert.equal(registry.getActiveModel("medium")?.variantId, "rev_11");

    // Tamper with the rollback target on disk: rollbackTier MUST refuse without mutating active state.
    fs.writeFileSync(files[10].filePath, "corrupted-rollback-target");
    await assert.rejects(() => registry.rollbackTier("medium"), ChecksumMismatchError);
    assert.equal(
      registry.getActiveModel("medium")?.variantId,
      "rev_11",
      "Active pointer must remain unchanged if rollback target fails SHA-256 verification",
    );

    const activeCheck = await registry.verifyActiveTier("medium");
    assert.equal(activeCheck.ok, true);
    assert.equal(activeCheck.failedFiles.length, 0);
  });
});

describe("The size of a download that is announced", () => {
  it("holds every file of the model, and the application", () => {
    const manifest = loadModelManifest(REAL_MANIFEST_PATH);
    for (const [id, tier] of Object.entries(MODEL_TIERS)) {
      const { variants, defaultVariantId } = manifest.tiers[id];
      const files = variants.find((v) => v.id === defaultVariantId).files.reduce((sum, file) => sum + file.sizeBytes, 0);
      for (const [platform, bytes] of Object.entries(tier.estimatedDownloadBytes)) {
        assert.ok(bytes > files + 2e8 && bytes < files + 5e8, `${id}, ${platform}: ${bytes} for ${files} of files`);
        assert.ok(tier.estimatedInstalledBytes[platform] >= bytes, `${id}, ${platform}`);
      }
    }
  });
});

describe("Why a download stopped, and what it left", () => {
  const SIZE = 64 * 1024;
  const payload = makePayload("A-PART-OF-A-MODEL|", SIZE);
  const spec = (url, filename = "one.gguf") => ({ role: "model", filename, url, sizeBytes: SIZE, sha256: sha256(payload) });
  const variant = (...files) => ({ id: "v", quantization: "Q4", precisionRank: 1, minSystemRamGb: 8, estimatedRuntimeRamGb: 4, repo: "r", revision: "0123456789abcdef", files });
  let dir;
  let server;
  let base;

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/gone") return res.writeHead(404).end();
      if (req.url === "/ill") return res.writeHead(503).end();
      res.writeHead(200, { "Content-Length": String(SIZE) });
      if (req.url === "/cut") return res.write(payload.subarray(0, SIZE / 2), () => setTimeout(() => res.destroy(), 30));
      if (req.url === "/silent") return void res.write(payload.subarray(0, 100));
      res.end(req.url === "/changed" ? makePayload("SOMETHING-ELSE|", SIZE) : payload);
    });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-why-"))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  after(() => new Promise((done) => (server.closeAllConnections(), server.close(done))));

  const why = (url, options) => downloadVariant(variant(spec(url)), dir, options).then(() => "arrived", failureOf);

  it("tells the network, the disk and a damaged file apart", async () => {
    const free = http.createServer();
    await new Promise((done) => free.listen(0, "127.0.0.1", done));
    const nobody = `http://127.0.0.1:${free.address().port}/`;
    await new Promise((done) => free.close(done));
    assert.deepEqual(
      [await why(`${base}/cut`), await why(`${base}/silent`, { timeoutMs: 200 }), await why(nobody), await why(`${base}/changed`)],
      ["network", "network", "network", "damaged"],
    );
    assert.deepEqual([await why(`${base}/gone`), await why(`${base}/ill`), await why(`${base}/whole`)], ["other", "other", "arrived"]);
  });

  it("says the disk is full, not that the connection broke", async (t) => {
    const refuses = (code) => () =>
      new Writable({ write: (_chunk, _encoding, done) => done(Object.assign(new Error("write failed"), { code })) });
    const file = path.join(dir, "from.gguf");
    fs.writeFileSync(file, payload);
    const written = t.mock.method(fs, "createWriteStream", refuses("ENOSPC"));
    assert.deepEqual([await why(`${base}/whole`), await why(pathToFileURL(file).href)], ["space", "space"]);
    written.mock.mockImplementation(refuses("EIO"));
    assert.equal(await why(`${base}/whole`), "other");
    assert.equal(failureOf(Object.assign(new Error("no folder"), { code: "ENOSPC" })), "space");
  });

  it("counts what is on the disk already, and takes it no second time", async () => {
    const two = variant(spec(`${base}/whole`), spec(`${base}/cut`, "two.gguf"));
    assert.equal(bytesKept(two, dir), 0);
    await assert.rejects(downloadVariant(two, dir));
    const kept = bytesKept(two, dir);
    assert.ok(kept > SIZE && kept < 2 * SIZE, `${kept} of ${2 * SIZE}`);

    // A part with more than the whole file is not a part of it.
    const waiting = path.join(dir, ".staging", "v-0123456789ab");
    fs.writeFileSync(path.join(waiting, "two.gguf.part"), Buffer.alloc(SIZE + 1));
    assert.equal(bytesKept(two, dir), SIZE);
    // Another version of the same model has nothing here.
    assert.equal(bytesKept({ ...two, revision: "fedcba9876543210" }, dir), 0);

    await downloadVariant(variant(spec(`${base}/whole`)), dir);
    assert.equal(bytesKept(two, dir), SIZE);
  });
});
