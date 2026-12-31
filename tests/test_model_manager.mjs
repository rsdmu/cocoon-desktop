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
    assert.deepEqual(Object.keys(manifestExplicit.tiers), ["small", "medium", "large"]);
    for (const [id, tier] of Object.entries(manifestExplicit.tiers)) {
      const first = tier.variants.find((v) => v.id === tier.defaultVariantId);
      // What the app says before the download is what it downloads.
      const [file, ...others] = first.files;
      const said = MODEL_TIERS[id];
      assert.deepEqual(others, []);
      assert.deepEqual([said.modelFilename, said.modelSizeBytes, said.modelSha256, said.quantization], [file.filename, file.sizeBytes, file.sha256, first.quantization]);
      assert.deepEqual([said.adapterId, said.modelFamily, said.modelLicense, said.targetRamGb], [tier.adapterId, tier.modelFamily, tier.license, tier.minSystemRamGb]);
      for (const { url } of tier.variants.flatMap((v) => v.files)) assert.match(url, /\/resolve\/[0-9a-f]{40}\//, "a file is pinned to one revision");
    }
  });

  it("rejects tampered manifests with bad SHA-256, non-permissive license, broken variant ref, or path traversal", () => {
    const baseRaw = JSON.parse(fs.readFileSync(REAL_MANIFEST_PATH, "utf-8"));

    const cases = [
      {
        name: "bad-sha256",
        mutate: (m) => {
          m.tiers.medium.variants[0].files[0].sha256 = "not-a-valid-sha256";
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
          m.tiers.medium.defaultVariantId = "nonexistent_quant";
        },
        pattern: /does not match any variant/i,
      },
      {
        name: "unsafe-filename",
        mutate: (m) => {
          m.tiers.medium.variants[0].files[0].filename = "../escape.gguf";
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
          const [file] = m.tiers.medium.variants[0].files;
          for (const n of [1, 2]) m.tiers.medium.variants[0].files.push({ ...file, role: "tuning", filename: `learned-${n}.gguf` });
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
});

describe("Downloader — HTTP Range resume, file://, both files or none, and tamper rejection", () => {
  let tmpDir;
  let httpServer;
  const modelShardBytes = makePayload("COCOON-MODEL-SHARD-", 4096);
  const tuningBytes = makePayload("COCOON-TUNING-", 6144);
  const tamperedShardBytes = makePayload("TAMPERED-CORRUPTED-PAYLOAD-", 6144);

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-dl-test-"));
    const routes = new Map([
      ["/model-shard.gguf", modelShardBytes],
      ["/tuning.gguf", tuningBytes],
      ["/tampered.gguf", tamperedShardBytes],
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

  it("downloads a model and what it learned together, checks both, and takes neither a second time", async () => {
    const modelsDir = path.join(tmpDir, "multi-shard-ok");
    const variant = {
      id: "gsq_rco_iq3_xxs",
      quantization: "GSQ-RCO IQ3_XXS",
      precisionRank: 1,
      minSystemRamGb: 24,
      estimatedRuntimeRamGb: 17.5,
      repo: "ISTA-DASLab/Muse-Glimmer-1.5-30B-GSQ-RCO-GGUF",
      revision: "5ad37d0645bfce69cab202c1077fad1243e25bed",
      files: [
        {
          role: "model",
          filename: "Glimmer-model.gguf",
          url: `${httpServer.baseUrl}/model-shard.gguf`,
          sizeBytes: modelShardBytes.length,
          sha256: sha256(modelShardBytes),
        },
        {
          role: "tuning",
          filename: "cocoon-glimmer-1.gguf",
          url: `${httpServer.baseUrl}/tuning.gguf`,
          sizeBytes: tuningBytes.length,
          sha256: sha256(tuningBytes),
        },
      ],
    };

    const installed = await downloadVariant(variant, modelsDir);
    assert.equal(installed.length, 2);
    assert.equal(installed[0].role, "model");
    assert.equal(installed[1].role, "tuning");
    assert.equal(await verifyFileSha256(installed[0].path, sha256(modelShardBytes)), true);
    assert.equal(await verifyFileSha256(installed[1].path, sha256(tuningBytes)), true);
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
            url: `${httpServer.baseUrl}/tampered.gguf`,
            sizeBytes: tuningBytes.length,
            sha256: sha256(tuningBytes),
          },
          activeDir,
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
      id: "tampered",
      quantization: "GSQ-RCO IQ3_XXS",
      precisionRank: 1,
      minSystemRamGb: 24,
      estimatedRuntimeRamGb: 17.5,
      repo: "Test/Glimmer",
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
          role: "tuning",
          filename: "shard2-tampered.gguf",
          url: `${httpServer.baseUrl}/tampered.gguf`,
          sizeBytes: tuningBytes.length,
          sha256: sha256(tuningBytes),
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

describe("ModelRegistryStore — atomic activation, and verified rollback", () => {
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

  it("activates variants atomically and rolls back with on-disk SHA-256 verification", async () => {
    const registry = new ModelRegistryStore(stateDir);

    const v1File = writeModelFixture("Inkling-2-Mini-Q4_K_M.gguf", "inkling-q4-v1-bytes");
    const v1Spec = {
      id: "q4_k_m",
      quantization: "Q4_K_M",
      precisionRank: 1,
      minSystemRamGb: 8,
      estimatedRuntimeRamGb: 4.2,
      repo: "ISTA-DASLab/Inkling-2-Mini-GSQ-RCO-GGUF",
      revision: "rev1",
      files: [
        {
          role: "model",
          filename: "Inkling-2-Mini-Q4_K_M.gguf",
          url: pathToFileURL(v1File.filePath).toString(),
          sizeBytes: v1File.sizeBytes,
          sha256: v1File.sha256,
        },
      ],
    };

    const activeV1 = await registry.activateVariant(
      "medium",
      v1Spec,
      [
        {
          role: "model",
          filename: "Inkling-2-Mini-Q4_K_M.gguf",
          path: v1File.filePath,
          sizeBytes: v1File.sizeBytes,
          sha256: v1File.sha256,
        },
      ],
      "2026.12.13-v1",
      {
        modelFamily: "inkling-2-mini",
        baseModel: "thinkingmachines/Inkling-2-Mini",
        adapterId: "inkling-2-mini",
        license: "Apache-2.0",
      },
    );

    assert.equal(activeV1.variantId, "q4_k_m");
    assert.equal(fs.existsSync(path.join(stateDir, "active-models.json")), true);
    assert.equal(registry.getRollbackStack("medium").length, 0);

    const v2File = writeModelFixture("Inkling-2-Mini-Q6_K.gguf", "inkling-q6-v2-bytes");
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
          filename: "Inkling-2-Mini-Q6_K.gguf",
          url: pathToFileURL(v2File.filePath).toString(),
          sizeBytes: v2File.sizeBytes,
          sha256: v2File.sha256,
        },
      ],
    };

    await registry.activateVariant(
      "medium",
      v2Spec,
      [
        {
          role: "model",
          filename: "Inkling-2-Mini-Q6_K.gguf",
          path: v2File.filePath,
          sizeBytes: v2File.sizeBytes,
          sha256: v2File.sha256,
        },
      ],
      "2026.12.20-v2",
      {
        modelFamily: "inkling-2-mini",
        baseModel: "thinkingmachines/Inkling-2-Mini",
        adapterId: "inkling-2-mini",
        license: "Apache-2.0",
      },
    );

    assert.equal(registry.getActiveModel("medium")?.variantId, "q6_k");
    assert.equal(registry.getRollbackStack("medium").length, 1);
    assert.equal(registry.getRollbackStack("medium")[0].record.variantId, "q4_k_m");

    const rb2 = await registry.rollbackTier("medium");
    assert.equal(rb2.restored.variantId, "q4_k_m");
    assert.equal(registry.getActiveModel("medium")?.variantId, "q4_k_m");
    assert.equal(registry.getRollbackStack("medium").length, 0);

    await assert.rejects(() => registry.rollbackTier("medium"), ModelRollbackError);
  });

  it("leaves aside the models of a size or a family that is gone, and keeps their files", async () => {
    const dir = path.join(tmpDir, "state-older");
    const old = writeModelFixture("old.gguf", "an older model");
    const record = (tier, adapterId) => ({ tier, variantId: "gsq_rco_iq3_xxs", adapterId, files: [{ role: "model", filename: "old.gguf", path: old.filePath, sizeBytes: old.sizeBytes, sha256: old.sha256 }] });
    const back = (tier, adapterId) => ({ rollbackId: "rb", tier, record: record(tier, adapterId) });
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "active-models.json"), JSON.stringify({
      schemaVersion: "1.0.0",
      activeByTier: { small: record("small", "nanbeige-4.3"), medium: record("medium", "inkling-2-mini"), large: record("large", "qwen4-35b-a3b") },
      rollbackStack: { small: [back("small", "nanbeige-4.3")], medium: [back("medium", "inkling-2-mini")], large: [back("large", "qwen4-35b-a3b"), null] },
    }));
    const registry = new ModelRegistryStore(dir);
    assert.equal(registry.getActiveModel("medium")?.adapterId, "inkling-2-mini");
    // The small size is back with another model: the one of before is not taken for it.
    assert.equal(registry.getActiveModel("small"), null);
    assert.deepEqual(registry.getRollbackStack("small"), []);
    assert.equal(registry.getRollbackStack("medium").length, 1);
    assert.equal(registry.getActiveModel("large"), null);
    assert.deepEqual(registry.getRollbackStack("large"), []);
    assert.ok(fs.existsSync(old.filePath));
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
  /** What a Wi-Fi network answers in place of all, until one signs in. */
  let hotel = null;

  before(async () => {
    server = http.createServer((req, res) => {
      if (req.url === "/gone") return res.writeHead(404).end();
      if (req.url === "/ill") return res.writeHead(503).end();
      if (req.url === "/sign-in") return res.writeHead(511).end();
      if (req.url === "/welcome") return res.writeHead(200, { "Content-Type": "text/html" }).end("<h1>Welcome</h1>");
      if (hotel === "page") return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end("<h1>Welcome</h1>");
      if (hotel === "words") return res.writeHead(200, { "Content-Length": "7" }).end("Welcome");
      if (hotel === "elsewhere") return res.writeHead(302, { Location: "/welcome" }).end();
      const from = Number(/^bytes=(\d+)-/.exec(req.headers.range ?? "")?.[1] ?? 0);
      if (req.url === "/whole" && from) return res.writeHead(206, { "Content-Length": String(SIZE - from), "Content-Range": `bytes ${from}-${SIZE - 1}/${SIZE}` }).end(payload.subarray(from));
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

  it("keeps what came when a Wi-Fi network answers with its own page, and goes on after the sign-in", async (t) => {
    t.after(() => void (hotel = null));
    const part = path.join(dir, ".staging", "v-0123456789ab", "one.gguf.part");
    fs.mkdirSync(path.dirname(part), { recursive: true });
    fs.writeFileSync(part, payload.subarray(0, SIZE / 2));
    for (hotel of ["page", "words", "elsewhere"]) {
      assert.equal(await why(`${base}/whole`), "network", hotel);
      assert.deepEqual(fs.readFileSync(part), payload.subarray(0, SIZE / 2), `${hotel}: what came is still there`);
    }
    assert.equal(await why(`${base}/sign-in`), "network");
    hotel = null;
    let resumed = 0;
    assert.equal(await why(`${base}/whole`, { onProgress: ({ resumedFromBytes }) => (resumed = Math.max(resumed, resumedFromBytes)) }), "arrived");
    assert.equal(resumed, SIZE / 2);
  });

  it("does not call a page « damaged » when nothing had come yet", async (t) => {
    t.after(() => void (hotel = null));
    hotel = "page";
    assert.equal(await why(`${base}/whole`), "network");
    assert.equal(fs.existsSync(path.join(dir, ".staging", "v-0123456789ab", "one.gguf.part")), false);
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
