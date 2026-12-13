import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { DocxArchive, checkGeneratedPackage, generateDocx } from "@usejunior/docx-core";
import {
  FileLockContentionError,
  PathGuard,
  PathPolicyError,
  SafeDocxWriter,
  StaleEditError,
  acquireFileLock,
  compareDocx,
  computeSha256,
  createDocx,
  editDocx,
  listRevisions,
  readDocx,
  restoreRevision,
} from "../packages/adapters/docx/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MCP_SERVER_BIN = path.resolve(__dirname, "../packages/adapters/docx/dist/mcpServer.js");

/** Build a valid 4x4 RGBA PNG buffer with genuine CRC32 checksums. */
function makeValidPngBuffer(width = 4, height = 4) {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const typeBuf = Buffer.from(type, "ascii");
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rawRows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 4);
    row[0] = 0;
    for (let x = 0; x < width; x++) {
      const off = 1 + x * 4;
      row[off] = 27;
      row[off + 1] = 54;
      row[off + 2] = 93;
      row[off + 3] = 255;
    }
    rawRows.push(row);
  }
  const idat = deflateSync(Buffer.concat(rawRows));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function runProcess(args, stdinText = "") {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP_SERVER_BIN, ...args], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    if (stdinText) child.stdin.write(stdinText);
    child.stdin.end();
  });
}

describe("Cocoon Word Adapter (@cocoon/adapter-docx)", () => {
  let rootDir;
  let approvedDir;
  let readOnlyDir;
  let outsideDir;
  let guard;
  let pngPath;

  before(async () => {
    rootDir = await fsp.mkdtemp(path.join(os.tmpdir(), "cocoon-docx-test-"));
    approvedDir = path.join(rootDir, "approved");
    readOnlyDir = path.join(rootDir, "readonly");
    outsideDir = path.join(rootDir, "outside");
    await Promise.all([
      fsp.mkdir(approvedDir, { recursive: true }),
      fsp.mkdir(readOnlyDir, { recursive: true }),
      fsp.mkdir(outsideDir, { recursive: true }),
    ]);
    guard = new PathGuard([approvedDir], { readOnlyRoots: [readOnlyDir] });
    pngPath = path.join(approvedDir, "chart.png");
    await fsp.writeFile(pngPath, makeValidPngBuffer(16, 12));
  });

  after(async () => {
    if (rootDir) {
      await fsp.rm(rootDir, { recursive: true, force: true });
    }
  });

  it("creates a rich editable DOCX report with headings, bold/italic, lists, table, and PNG image and round-trips via readDocx", async () => {
    const reportPath = path.join(approvedDir, "quarterly-report.docx");
    const created = await createDocx(
      reportPath,
      {
        title: "Q4 Operations Report",
        author: "Cocoon Local",
        subject: "Quarterly Review",
        blocks: [
          { kind: "heading", level: 1, text: "Executive Summary" },
          {
            kind: "paragraph",
            runs: [
              { text: "Revenue increased by " },
              { text: "18.5%", bold: true },
              { text: " with " },
              { text: "zero cloud telemetry", italic: true },
              { text: "." },
            ],
          },
          { kind: "heading", level: 2, text: "Key Highlights" },
          { kind: "list", style: "bullet", items: ["Offline inference active", "Recoverable edits enabled"] },
          { kind: "heading", level: 3, text: "Next Steps" },
          { kind: "list", style: "numbered", items: ["Review figures", "Approve budget"] },
          {
            kind: "table",
            headers: ["Region", "Units", "Revenue"],
            rows: [
              ["North America", "1,200", "$240,000"],
              ["Europe", "950", "$190,000"],
            ],
          },
          {
            kind: "image",
            imagePath: pngPath,
            altText: "Quarterly trend chart",
            caption: "Figure 1: Quarterly trend chart",
            widthInches: 2.5,
          },
        ],
      },
      guard,
    );

    assert.equal(created.receipt.previousSha256, null);
    assert.ok(created.receipt.newSha256.length === 64);
    assert.deepEqual(created.mediaFiles, ["word/media/image1.png"]);
    assert.deepEqual(created.unsupportedWarnings, []);

    // Verify OOXML ZIP structure and ECMA-376 structural checks directly.
    const rawBytes = await fsp.readFile(reportPath);
    const pkgCheck = await checkGeneratedPackage(rawBytes);
    assert.equal(pkgCheck.ok, true, `Expected valid OOXML package, got: ${JSON.stringify(pkgCheck.issues)}`);
    const archive = await DocxArchive.load(rawBytes);
    const files = archive.listFiles();
    assert.ok(files.includes("word/document.xml"));
    assert.ok(files.includes("word/media/image1.png"));
    assert.ok(files.includes("[Content_Types].xml"));
    assert.ok(files.includes("word/_rels/document.xml.rels"));

    const docXml = await archive.getDocumentXml();
    assert.ok(docXml.includes("<w:b/>") || docXml.includes("<w:b "), "Expected bold run markup");
    assert.ok(docXml.includes("<w:i/>") || docXml.includes("<w:i "), "Expected italic run markup");
    assert.ok(docXml.includes("w:drawing"), "Expected w:drawing element for embedded image");
    assert.ok(docXml.includes("a:blip"), "Expected a:blip reference inside drawing");

    const ctXml = await archive.getFile("[Content_Types].xml");
    assert.ok(ctXml?.includes('Extension="png"') && ctXml.includes("image/png"));
    const relsXml = await archive.getFile("word/_rels/document.xml.rels");
    assert.ok(relsXml?.includes("relationships/image") && relsXml.includes("media/image1.png"));

    // Verify round-trip readDocx.
    const parsed = await readDocx(reportPath, guard);
    assert.equal(parsed.metadata.title, "Q4 Operations Report");
    assert.equal(parsed.metadata.author, "Cocoon Local");
    assert.equal(parsed.headings.length, 3);
    assert.deepEqual(
      parsed.headings.map((h) => [h.level, h.text]),
      [
        [1, "Executive Summary"],
        [2, "Key Highlights"],
        [3, "Next Steps"],
      ],
    );
    assert.ok(parsed.plainText.includes("Revenue increased by 18.5% with zero cloud telemetry."));
    assert.equal(parsed.lists.length, 2);
    assert.ok(parsed.lists.some((l) => l.kind === "bullet" && l.items.length === 2));
    assert.ok(parsed.lists.some((l) => l.kind === "numbered" && l.items.length === 2));
    assert.equal(parsed.tables.length, 1);
    assert.deepEqual(parsed.tables[0].headers, ["Region", "Units", "Revenue"]);
    assert.equal(parsed.tables[0].records[0].Region, "North America");
    assert.equal(parsed.tables[0].records[1].Revenue, "$190,000");
    assert.deepEqual(parsed.images, ["word/media/image1.png"]);
  });

  it("creates a letter from a DOCX template preserving template styles and substituting variables", async () => {
    const templatePath = path.join(approvedDir, "letter-template.docx");
    const templateBuf = await generateDocx({
      meta: { title: "Template", author: "Brand Team", createdIso: "2026-01-01T00:00:00Z" },
      styles: [
        {
          styleId: "CompanyBanner",
          name: "Company Banner",
          type: "paragraph",
          basedOn: "Normal",
          run: { bold: true, sizePt: 16, colorHex: "7C2D12", font: "Georgia" },
        },
        {
          styleId: "Heading1",
          name: "heading 1",
          type: "paragraph",
          basedOn: "Normal",
          run: { bold: true, sizePt: 15, colorHex: "9A3412", font: "Georgia" },
        },
      ],
      sections: [
        {
          blocks: [
            { kind: "paragraph", styleId: "CompanyBanner", runs: [{ kind: "text", text: "ACME ADVISORY LETTERHEAD" }] },
            { kind: "paragraph", runs: [{ kind: "text", text: "Dear {{RECIPIENT}}," }] },
          ],
        },
      ],
    });
    await fsp.writeFile(templatePath, templateBuf);

    const letterPath = path.join(approvedDir, "client-letter.docx");
    await createDocx(
      letterPath,
      {
        title: "Engagement Letter",
        templatePath,
        templateVariables: { RECIPIENT: "Marie Laurent" },
        blocks: [
          { kind: "heading", level: 1, text: "Scope of Work" },
          { kind: "paragraph", text: "We are pleased to confirm our engagement terms below." },
          { kind: "list", style: "bullet", items: ["Monthly review", "Quarterly compliance memo"] },
        ],
      },
      guard,
    );

    const letterBytes = await fsp.readFile(letterPath);
    const letterCheck = await checkGeneratedPackage(letterBytes);
    assert.equal(letterCheck.ok, true, `Template output failed structural check: ${JSON.stringify(letterCheck.issues)}`);
    const letterArchive = await DocxArchive.load(letterBytes);
    const stylesXml = await letterArchive.getStylesXml();
    assert.ok(stylesXml?.includes('w:styleId="CompanyBanner"'), "Custom template style must be preserved");
    assert.ok(stylesXml?.includes("7C2D12"), "Template style color must be preserved");
    assert.ok(stylesXml?.includes("Georgia"), "Template style font must be preserved");

    const parsed = await readDocx(letterPath, guard);
    assert.ok(parsed.plainText.includes("ACME ADVISORY LETTERHEAD"));
    assert.ok(parsed.plainText.includes("Dear Marie Laurent,"));
    assert.ok(parsed.plainText.includes("We are pleased to confirm our engagement terms below."));
    assert.equal(parsed.headings[0].text, "Scope of Work");
    assert.equal(parsed.lists.length, 1);
    assert.equal(parsed.lists[0].items.length, 2);
  });

  it("edits an existing DOCX in tracked-changes mode and clean mode via @usejunior/docx-core", async () => {
    const docPath = path.join(approvedDir, "contract.docx");
    await createDocx(
      docPath,
      {
        title: "Service Agreement",
        blocks: [
          { kind: "heading", level: 1, text: "Payment Terms" },
          { kind: "paragraph", text: "Invoices are due within 30 days of receipt." },
          { kind: "paragraph", text: "Late balances accrue no interest." },
        ],
      },
      guard,
    );

    // 1. Tracked-changes edit
    const beforeTracked = await readDocx(docPath, guard);
    const trackedRes = await editDocx(
      docPath,
      [
        { kind: "replace_text", findText: "30 days", replaceText: "45 days" },
        {
          kind: "insert_paragraph",
          anchorText: "45 days",
          position: "after",
          text: "Electronic wire transfer is preferred.",
        },
      ],
      guard,
      { expectedSha256: beforeTracked.sha256, mode: "tracked", author: "Cocoon" },
    );
    assert.equal(trackedRes.mode, "tracked");
    assert.equal(trackedRes.appliedEdits, 2);
    assert.ok(trackedRes.previewDiff.includes("45 days"));

    const trackedArchive = await DocxArchive.load(await fsp.readFile(docPath));
    const trackedXml = await trackedArchive.getDocumentXml();
    assert.ok(trackedXml.includes("<w:del ") && trackedXml.includes('w:author="Cocoon"'));
    assert.ok(trackedXml.includes("<w:ins ") && trackedXml.includes("45 days"));

    const afterTracked = await readDocx(docPath, guard);
    assert.ok(afterTracked.trackedChanges.length >= 2, "Expected tracked changes on round-trip read");
    assert.ok(
      afterTracked.trackedChanges.some((c) => c.revisions.some((r) => r.type === "DELETION" && r.text.includes("30"))),
    );
    assert.ok(
      afterTracked.trackedChanges.some((c) => c.revisions.some((r) => r.type === "INSERTION" && r.text.includes("45"))),
    );

    // 2. Clean-mode edit on a separate file
    const cleanPath = path.join(approvedDir, "clean-memo.docx");
    await createDocx(
      cleanPath,
      { blocks: [{ kind: "paragraph", text: "Status: Draft v1 for internal discussion." }] },
      guard,
    );
    const beforeClean = await readDocx(cleanPath, guard);
    const cleanRes = await editDocx(
      cleanPath,
      [{ kind: "replace_text", findText: "Draft v1", replaceText: "Final v2" }],
      guard,
      { expectedSha256: beforeClean.sha256, mode: "clean" },
    );
    assert.equal(cleanRes.mode, "clean");

    const cleanArchive = await DocxArchive.load(await fsp.readFile(cleanPath));
    const cleanXml = await cleanArchive.getDocumentXml();
    assert.ok(!cleanXml.includes("<w:ins ") && !cleanXml.includes("<w:del "), "Clean mode must not emit redlines");

    const afterClean = await readDocx(cleanPath, guard);
    assert.ok(afterClean.plainText.includes("Status: Final v2 for internal discussion."));
    assert.equal(afterClean.trackedChanges.length, 0);
  });

  it("compares original vs revised DOCX via @usejunior/docx-compare and writes redline output", async () => {
    const origPath = path.join(approvedDir, "policy-v1.docx");
    const revPath = path.join(approvedDir, "policy-v2.docx");
    const diffPath = path.join(approvedDir, "policy-redline.docx");

    await createDocx(
      origPath,
      {
        blocks: [
          { kind: "heading", level: 1, text: "Privacy Policy" },
          { kind: "paragraph", text: "Data is retained locally for 90 days." },
          { kind: "paragraph", text: "No external sharing is permitted." },
        ],
      },
      guard,
    );
    await createDocx(
      revPath,
      {
        blocks: [
          { kind: "heading", level: 1, text: "Privacy Policy" },
          { kind: "paragraph", text: "Data is retained locally for 180 days with encryption." },
          { kind: "paragraph", text: "No external sharing is permitted." },
        ],
      },
      guard,
    );

    const compared = await compareDocx(origPath, revPath, guard, diffPath, { author: "Cocoon Compare" });
    assert.ok(compared.stats.insertions >= 1);
    assert.ok(compared.stats.deletions >= 1);
    assert.ok(compared.insertions.some((t) => t.includes("180") || t.includes("encryption")));
    assert.ok(compared.deletions.some((t) => t.includes("90")));
    assert.ok(compared.receipt !== null);
    assert.equal(compared.outputPath, await fsp.realpath(diffPath));

    const redlineRead = await readDocx(diffPath, guard);
    assert.ok(redlineRead.trackedChanges.length >= 1);
  });

  it("rejects stale edits cleanly when file changes externally after reading", async () => {
    const stalePath = path.join(approvedDir, "stale-check.docx");
    await createDocx(stalePath, { blocks: [{ kind: "paragraph", text: "Original budget: $10,000." }] }, guard);
    const firstRead = await readDocx(stalePath, guard);

    // Simulate external modification after firstRead.
    await editDocx(
      stalePath,
      [{ kind: "replace_text", findText: "$10,000", replaceText: "$12,500" }],
      guard,
      { expectedSha256: firstRead.sha256, mode: "clean" },
    );
    const externalBytes = await fsp.readFile(stalePath);

    await assert.rejects(
      () =>
        editDocx(
          stalePath,
          [{ kind: "replace_text", findText: "$10,000", replaceText: "$99,000" }],
          guard,
          { expectedSha256: firstRead.sha256, mode: "clean" },
        ),
      (err) => err instanceof StaleEditError && err.code === "STALE_EDIT_DETECTED",
    );

    // Ensure externally modified file was NOT overwritten.
    const afterFailedBytes = await fsp.readFile(stalePath);
    assert.equal(Buffer.compare(externalBytes, afterFailedBytes), 0);
  });

  it("enforces single-writer advisory lock contention and cleans up stale dead-PID locks", async () => {
    const lockedPath = path.join(approvedDir, "locked.docx");
    await createDocx(lockedPath, { blocks: [{ kind: "paragraph", text: "Shared file content." }] }, guard);
    const read1 = await readDocx(lockedPath, guard);

    const holder = await acquireFileLock(lockedPath);
    try {
      await assert.rejects(
        () => acquireFileLock(lockedPath, { waitTimeoutMs: 40, pollIntervalMs: 15 }),
        (err) => err instanceof FileLockContentionError && err.code === "FILE_LOCK_CONTENTION",
      );
      await assert.rejects(
        () =>
          editDocx(
            lockedPath,
            [{ kind: "replace_text", findText: "Shared", replaceText: "Updated" }],
            guard,
            { expectedSha256: read1.sha256, mode: "clean", lockOptions: { waitTimeoutMs: 40 } },
          ),
        (err) => err instanceof FileLockContentionError && err.code === "FILE_LOCK_CONTENTION",
      );
    } finally {
      await holder.release();
    }

    // After release, editing succeeds cleanly.
    const editRes = await editDocx(
      lockedPath,
      [{ kind: "replace_text", findText: "Shared", replaceText: "Updated" }],
      guard,
      { expectedSha256: read1.sha256, mode: "clean" },
    );
    assert.ok(editRes.receipt.newSha256 !== read1.sha256);

    // Simulate a stale lock left behind by a dead process / expired timestamp.
    const staleLockPath = path.join(path.dirname(await fsp.realpath(lockedPath)), ".locked.docx.cocoon-lock");
    await fsp.writeFile(
      staleLockPath,
      JSON.stringify({
        pid: 999999,
        hostname: os.hostname(),
        token: "deadbeef",
        targetPath: lockedPath,
        acquiredAtMs: Date.now() - 10 * 60 * 1000,
        createdAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      }),
      "utf8",
    );
    const recovered = await acquireFileLock(lockedPath, { staleLockMs: 60_000 });
    await recovered.release();
  });

  it("creates recoverable backups and restores byte-identical original content via restoreRevision", async () => {
    const revPath = path.join(approvedDir, "recoverable.docx");
    await createDocx(revPath, { blocks: [{ kind: "paragraph", text: "Version 1 exact baseline." }] }, guard);
    const v1Bytes = await fsp.readFile(revPath);
    const v1Sha = computeSha256(v1Bytes);

    const editRes = await editDocx(
      revPath,
      [{ kind: "replace_text", findText: "Version 1", replaceText: "Version 2" }],
      guard,
      { expectedSha256: v1Sha, mode: "clean" },
    );
    assert.ok(editRes.receipt.backupPath !== null);
    assert.equal(editRes.receipt.previousSha256, v1Sha);

    const revisions = await listRevisions(revPath, guard);
    assert.ok(revisions.length >= 2);
    assert.equal(revisions[0].revisionId, editRes.receipt.revisionId);

    const restoreReceipt = await restoreRevision(editRes.receipt.revisionId, guard);
    assert.equal(restoreReceipt.newSha256, v1Sha);
    const restoredBytes = await fsp.readFile(revPath);
    assert.equal(Buffer.compare(v1Bytes, restoredBytes), 0, "Restored file must be byte-identical to original");
  });

  it("blocks access outside approved directories, read-only writes, and symlink escapes", async () => {
    const outsideFile = path.join(outsideDir, "secret.docx");
    await fsp.writeFile(outsideFile, "outside");

    // 1. Direct outside write & read blocked.
    await assert.rejects(
      () => createDocx(path.join(outsideDir, "nope.docx"), { blocks: [{ kind: "paragraph", text: "x" }] }, guard),
      (err) => err instanceof PathPolicyError && err.code === "PATH_POLICY_DENIED",
    );
    await assert.rejects(
      () => readDocx(outsideFile, guard),
      (err) => err instanceof PathPolicyError && err.code === "PATH_POLICY_DENIED",
    );

    // 2. Existing symlink escape inside approved dir blocked.
    const symlinkEscape = path.join(approvedDir, "escape-link.docx");
    await fsp.symlink(outsideFile, symlinkEscape);
    await assert.rejects(
      () => readDocx(symlinkEscape, guard),
      (err) => err instanceof PathPolicyError && err.code === "PATH_POLICY_DENIED",
    );

    // 3. Dangling symlink write escape inside approved dir blocked.
    const danglingEscape = path.join(approvedDir, "dangling-escape.docx");
    await fsp.symlink(path.join(outsideDir, "new-outside.docx"), danglingEscape);
    await assert.rejects(
      () => createDocx(danglingEscape, { blocks: [{ kind: "paragraph", text: "escape" }] }, guard),
      (err) => err instanceof PathPolicyError && err.code === "PATH_POLICY_DENIED",
    );

    // 4. Read-only root allows read, denies write.
    const roDoc = path.join(readOnlyDir, "ro-sample.docx");
    const roBuf = await generateDocx({ sections: [{ blocks: [{ kind: "paragraph", runs: [{ kind: "text", text: "Read only doc" }] }] }] });
    await fsp.writeFile(roDoc, roBuf);
    const roRead = await readDocx(roDoc, guard);
    assert.ok(roRead.plainText.includes("Read only doc"));
    await assert.rejects(
      () => new SafeDocxWriter(guard).writeAtomic({ targetPath: roDoc, content: roBuf, summary: "denied" }),
      (err) => err instanceof PathPolicyError && err.code === "PATH_POLICY_DENIED",
    );
  });

  it("detects and warns on unsupported OOXML features (SmartArt & VBA macros) without dropping them", async () => {
    const complexPath = path.join(approvedDir, "with-smartart-and-vba.docx");
    await createDocx(complexPath, { blocks: [{ kind: "paragraph", text: "Document with complex parts." }] }, guard);

    // Inject SmartArt diagram XML and VBA macro binary into the DOCX zip.
    const archive = await DocxArchive.load(await fsp.readFile(complexPath));
    archive.setFile("word/diagrams/data1.xml", '<?xml version="1.0" encoding="UTF-8"?><dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram"/>');
    archive.setFile("word/vbaProject.bin", Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    await fsp.writeFile(complexPath, await archive.save());

    const readRes = await readDocx(complexPath, guard);
    assert.ok(readRes.unsupportedWarnings.some((w) => /SmartArt/i.test(w) && w.includes("word/diagrams/data1.xml")));
    assert.ok(readRes.unsupportedWarnings.some((w) => /VBA/i.test(w) && w.includes("word/vbaProject.bin")));

    const editRes = await editDocx(
      complexPath,
      [{ kind: "replace_text", findText: "complex parts", replaceText: "preserved parts" }],
      guard,
      { expectedSha256: readRes.sha256, mode: "clean" },
    );
    assert.ok(editRes.unsupportedWarnings.length >= 2);
    assert.ok(editRes.receipt.unsupportedWarnings.length >= 2);

    // Verify opaque parts survived untouched after editing!
    const afterArchive = await DocxArchive.load(await fsp.readFile(complexPath));
    assert.ok(afterArchive.hasFile("word/diagrams/data1.xml"), "SmartArt part must not be silently dropped");
    assert.ok(afterArchive.hasFile("word/vbaProject.bin"), "VBA part must not be silently dropped");
  });

  it("serves both direct JSON CLI mode and stdio JSON-RPC 2.0 MCP mode", async () => {
    const cliDoc = path.join(approvedDir, "cli-mcp-test.docx");
    const createPayload = JSON.stringify({
      targetPath: cliDoc,
      spec: { title: "CLI Doc", blocks: [{ kind: "heading", level: 1, text: "Hello MCP" }] },
    });
    const cliCreate = await runProcess(["--cli", "word_create", "--roots", approvedDir, "--input", createPayload]);
    assert.equal(cliCreate.code, 0, cliCreate.stderr);
    const cliCreateJson = JSON.parse(cliCreate.stdout.trim());
    assert.equal(cliCreateJson.ok, true);
    assert.ok(cliCreateJson.result.receipt.newSha256.length === 64);

    // Exercise MCP stdio server with initialize, tools/list, and tools/call (word_read).
    const rpcInput = [
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "word_read", arguments: { path: cliDoc } } }),
    ].join("\n") + "\n";

    const mcpRun = await runProcess(["--roots", approvedDir], rpcInput);
    assert.equal(mcpRun.code, 0, mcpRun.stderr);
    const responses = mcpRun.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(responses.length, 3);
    assert.equal(responses[0].result.serverInfo.name, "cocoon-adapter-docx");
    const toolNames = responses[1].result.tools.map((t) => t.name);
    assert.deepEqual(toolNames, [
      "word_read",
      "word_create",
      "word_edit",
      "word_compare",
      "word_restore_revision",
    ]);
    assert.equal(responses[2].result.structuredContent.metadata.title, "CLI Doc");
    assert.equal(responses[2].result.structuredContent.headings[0].text, "Hello MCP");
  });
});
