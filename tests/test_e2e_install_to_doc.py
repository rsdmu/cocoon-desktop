"""End-to-end acceptance test: clean isolated Cocoon runtime -> local Goose inference ->
preview -> recoverable saved Word/Excel/PowerPoint/Email/OCR outputs with network blocked.
"""

from __future__ import annotations

import json
import os
import pathlib
import subprocess
import tempfile

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_ROOT = REPO_ROOT.parent / "data"


def _offline_env(extra: dict[str, str] | None = None) -> dict[str, str]:
    env = {
        **os.environ,
        "GOOSE_TELEMETRY_OFF": "1",
        "GOOSE_DISABLE_KEYRING": "1",
        "HF_HUB_OFFLINE": "1",
        "HTTP_PROXY": "http://127.0.0.1:9",
        "HTTPS_PROXY": "http://127.0.0.1:9",
        "NO_PROXY": "127.0.0.1,localhost",
        "COCOON_TIER": "small",
    }
    if extra:
        env.update(extra)
    return env


def test_e2e_task_coordinator_offline_install_to_saved_documents() -> None:
    goose_bin = DATA_ROOT / "runtime" / "darwin-arm64" / "goose"
    model_path = DATA_ROOT / "models" / "Qwen3.5-2B-Q4_K_M.gguf"
    assert goose_bin.exists(), f"Missing Goose binary at {goose_bin}"
    assert model_path.exists(), f"Missing Small GGUF at {model_path}"

    node_script = r"""
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PermissionStore } from "./packages/desktop/dist/main/permissions.js";
import { LocalBackupManager } from "./packages/desktop/dist/main/localBackup.js";
import { AdapterBridge, resolveRuntimePaths } from "./packages/desktop/dist/main/adapterBridge.js";
import { TaskCoordinator } from "./packages/desktop/dist/main/taskCoordinator.js";

const tmpRoot = process.env.E2E_TMP_ROOT;
const dataDir = path.join(tmpRoot, "cocoon-data");
const workDir = path.join(tmpRoot, "approved-work");
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(workDir, { recursive: true });

const paths = resolveRuntimePaths(dataDir);
const permissions = new PermissionStore(dataDir);
const backups = new LocalBackupManager(dataDir);
const bridge = new AdapterBridge(paths);
const coordinator = new TaskCoordinator(permissions, backups, bridge);

// Grant access to approved user work directory & bundled examples
permissions.grantPath(workDir, "directory", false);
permissions.grantPath(paths.examplesDir, "directory", true);

// 1. Complete Word journey with real local Goose v1.63.0 + Qwen3.5-2B inference (offline)
const pdfExample = path.join(paths.examplesDir, "en", "facility-report.pdf");
const scanExample = path.join(paths.examplesDir, "en", "scanned-invoice.png");
const wordRes = await coordinator.runTask({
  id: "e2e-word-1",
  prompt: "Write a concise Word summary of the heating upgrade and invoice total.",
  shortcut: "word",
  locale: "en",
  selectedFiles: [pdfExample, scanExample],
  outputDirectory: workDir,
});
assert.equal(wordRes.status, "completed", `Word task failed: ${wordRes.errorMessage}`);
assert.ok(wordRes.preview && wordRes.preview.citations.length >= 2, "Expected verifiable citations from PDF + OCR scan");

const targetDocx = path.join(workDir, "facility-summary.docx");
const receipt1 = await coordinator.applyPreview("e2e-word-1", targetDocx);
assert.ok(fs.existsSync(targetDocx), "Expected saved DOCX on disk");
assert.ok(receipt1.newSha256.length === 64, "Expected valid SHA-256 receipt");
const firstBytes = fs.readFileSync(targetDocx);

// Verify round-trip read via safe-docx adapter
const readBack = await bridge.runDocxCli("e2e-readback", "word_read", [workDir], { path: targetDocx });
assert.equal(readBack.ok, true, `word_read failed: ${readBack.stderr}`);

// Apply a second edit and verify recoverable restore brings back byte-identical v1
const wordRes2 = await coordinator.runTask({
  id: "e2e-word-2",
  prompt: "Write a short updated memo noting inspection certificate HM-402.",
  shortcut: "word",
  locale: "en",
  selectedFiles: [targetDocx],
  outputDirectory: workDir,
});
assert.equal(wordRes2.status, "completed");
const receipt2 = await coordinator.applyPreview("e2e-word-2", targetDocx);
assert.ok(receipt2.backupPath && fs.existsSync(receipt2.backupPath), "Expected recoverable backup before overwrite");
await coordinator.restoreRevision(receipt2.revisionId);
assert.deepEqual(fs.readFileSync(targetDocx), firstBytes, "Restore must recover byte-identical v1 DOCX");

// 2. Excel journey: inspect bundled budget & write recoverable summary workbook
const xlsxExample = path.join(paths.examplesDir, "en", "quarterly-budget.xlsx");
const excelRes = await coordinator.runTask({
  id: "e2e-excel-1",
  prompt: "Summarize the quarterly budget variance into an Excel summary.",
  shortcut: "excel",
  locale: "en",
  selectedFiles: [xlsxExample],
  outputDirectory: workDir,
});
assert.equal(excelRes.status, "completed");
const outXlsx = path.join(workDir, "budget-summary.xlsx");
await coordinator.applyPreview("e2e-excel-1", outXlsx);
assert.ok(fs.existsSync(outXlsx), "Expected saved XLSX");

// 3. PowerPoint journey: inspect bundled briefing & save recoverable deck
const pptxExample = path.join(paths.examplesDir, "en", "projects-briefing.pptx");
const pptxRes = await coordinator.runTask({
  id: "e2e-pptx-1",
  prompt: "Create a 1-slide summary deck of Q2 community projects.",
  shortcut: "powerpoint",
  locale: "en",
  selectedFiles: [pptxExample],
  outputDirectory: workDir,
});
assert.equal(pptxRes.status, "completed");
const outPptx = path.join(workDir, "q2-summary.pptx");
await coordinator.applyPreview("e2e-pptx-1", outPptx);
assert.ok(fs.existsSync(outPptx), "Expected saved PPTX");

// 4. Email journey: send request MUST halt for explicit approval, then export on approval
const emlExample = path.join(paths.examplesDir, "en", "citizen-inquiry.eml");
const emailRes = await coordinator.runTask({
  id: "e2e-email-send",
  prompt: "Send a polite reply confirming library evening hours start April 1.",
  shortcut: "email",
  locale: "en",
  selectedFiles: [emlExample],
  outputDirectory: workDir,
});
assert.equal(emailRes.status, "needs_approval", "External email send MUST require explicit approval");
assert.ok(emailRes.preview?.pendingAction?.id, "Expected PendingApprovalRequest");
const approvedRes = await coordinator.decideApproval({
  requestId: emailRes.preview.pendingAction.id,
  approved: true,
  decidedAt: new Date().toISOString(),
});
assert.equal(approvedRes.status, "completed");
assert.ok(approvedRes.receipt && fs.existsSync(approvedRes.receipt.targetPath), "Expected exported .eml receipt");

// 5. French OCR scan verification
const frScan = path.join(paths.examplesDir, "fr", "facture-numerisee.png");
const frRes = await coordinator.runTask({
  id: "e2e-fr-ocr",
  prompt: "Extrais les informations de cette facture numérisée.",
  shortcut: "documents",
  locale: "fr",
  selectedFiles: [frScan],
  outputDirectory: workDir,
});
assert.equal(frRes.status, "completed");
assert.ok(frRes.preview?.citations.length >= 1, "Expected French OCR citation");

// 6. Verify diagnostics disclose local offline runtime & zero telemetry
const diag = bridge.getDiagnostics("0.1.0", permissions.listGrants().length, true);
assert.equal(diag.telemetryEnabled, false);
assert.equal(diag.offlineMode, true);
assert.equal(diag.modelLoaded, true);

console.log(JSON.stringify({
  ok: true,
  wordCitations: wordRes.preview.citations.length,
  docxBytes: firstBytes.length,
  xlsxBytes: fs.statSync(outXlsx).size,
  pptxBytes: fs.statSync(outPptx).size,
  emlSaved: approvedRes.receipt.targetPath,
  tier: diag.tier,
  modelFilename: diag.modelFilename,
}));
"""

    with tempfile.TemporaryDirectory(prefix="cocoon-e2e-") as tmp:
        env = _offline_env(
            {
                "E2E_TMP_ROOT": tmp,
                "COCOON_GOOSE_BIN": str(goose_bin),
                "COCOON_MODEL_PATH": str(model_path),
            }
        )
        proc = subprocess.run(
            ["node", "--input-type=module", "-e", node_script],
            cwd=str(REPO_ROOT),
            env=env,
            capture_output=True,
            text=True,
            timeout=300,
        )
        assert proc.returncode == 0, f"E2E failed:\nSTDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
        payload = json.loads(proc.stdout.strip().splitlines()[-1])
        assert payload["ok"] is True
        assert payload["wordCitations"] >= 2
        assert payload["docxBytes"] > 1000
        assert payload["xlsxBytes"] > 1000
        assert payload["pptxBytes"] > 1000
