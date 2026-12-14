import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createDocx, PathGuard, readDocx } from "../packages/adapters/docx/dist/index.js";
import { runLocalAgentToolLoop } from "../packages/inference/dist/index.js";
import { AdapterBridge, resolveRuntimePaths } from "../packages/desktop/dist/main/adapterBridge.js";
import { LocalBackupManager } from "../packages/desktop/dist/main/localBackup.js";
import { PermissionStore } from "../packages/desktop/dist/main/permissions.js";
import { TaskCoordinator } from "../packages/desktop/dist/main/taskCoordinator.js";

function makeMockStreamingRuntime(turns) {
  let turnIndex = 0;
  return {
    engineName: "mock-llama.cpp",
    engineVersion: "b13171",
    isRunning: () => true,
    getActiveAdapter: () => ({
      id: "nanbeige-4.3",
      buildSystemPrompt: (locale, extra) => `[${locale}] ${extra ?? ""}`,
    }),
    cancelActiveRequest: () => true,
    stop: async () => {},
    async streamChatCompletion(request) {
      const current = turns[Math.min(turnIndex, turns.length - 1)];
      turnIndex += 1;
      let acc = "";
      for (const chunk of current.tokens ?? []) {
        acc += chunk;
        request.onToken?.(chunk, acc);
      }
      return {
        content: acc,
        toolCalls: current.toolCalls ?? [],
        finishReason: (current.toolCalls?.length ?? 0) > 0 ? "tool_calls" : "stop",
        timings: {
          promptTokens: 50,
          completionTokens: (current.tokens ?? []).length,
          promptMs: 10,
          predictedMs: 20,
          promptTokensPerSecond: 100,
          tokensPerSecond: 50,
          ttftMs: 12,
          totalDurationMs: 30,
        },
        model: "mock.gguf",
        adapterId: "nanbeige-4.3",
        executionMode: "cpu",
        rawResponse: {},
      };
    },
    async chatCompletion(request) {
      return this.streamChatCompletion(request);
    },
  };
}

describe("TaskCoordinator — Live SSE Streaming & Multi-Turn Desktop Tool Loop", () => {
  let rootDir;
  let dataDir;
  let approvedDir;
  let permissions;
  let backups;
  let bridge;
  let coordinator;

  before(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-desktop-loop-"));
    dataDir = path.join(rootDir, "state");
    approvedDir = path.join(rootDir, "approved");
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(approvedDir, { recursive: true });

    const paths = resolveRuntimePaths(dataDir);
    permissions = new PermissionStore(dataDir, [paths.examplesDir]);
    permissions.grantPath(approvedDir, "directory", false);
    backups = new LocalBackupManager(dataDir);
    bridge = new AdapterBridge(paths);
    coordinator = new TaskCoordinator(permissions, backups, bridge);
  });

  after(async () => {
    await bridge.dispose();
    if (rootDir) fs.rmSync(rootDir, { recursive: true, force: true });
  });

  it("streams tokens, executes read-only word_read, previews word_create, saves real .docx, and restores backup", async () => {
    const sourceDocx = path.join(approvedDir, "source-brief.docx");
    const targetDocx = path.join(approvedDir, "summary-report.docx");
    const guard = new PathGuard([approvedDir]);

    await createDocx(
      sourceDocx,
      {
        title: "Q3 Water Main Upgrade",
        blocks: [
          { kind: "heading", level: 1, text: "Q3 Water Main Upgrade" },
          { kind: "paragraph", text: "Budget approved: 145000 CAD for Maple Avenue." },
        ],
      },
      guard,
    );
    await createDocx(
      targetDocx,
      {
        title: "Previous Summary",
        blocks: [{ kind: "paragraph", text: "Original content prior to LLM update." }],
      },
      guard,
    );
    const originalBytes = fs.readFileSync(targetDocx);

    const mockRuntime = makeMockStreamingRuntime([
      {
        tokens: [],
        toolCalls: [
          {
            id: "call_read_1",
            name: "word_read",
            arguments: { path: sourceDocx },
            rawArguments: JSON.stringify({ path: sourceDocx }),
            source: "openai",
          },
        ],
      },
      {
        tokens: ["Preparing ", "your ", "Word ", "summary..."],
        toolCalls: [
          {
            id: "call_write_1",
            name: "word_create",
            arguments: {
              path: targetDocx,
              title: "Maple Avenue Summary",
              paragraphs: [
                "Water main upgrade budget is 145000 CAD.",
                "Reviewed locally from source-brief.docx.",
              ],
            },
            rawArguments: JSON.stringify({
              path: targetDocx,
              title: "Maple Avenue Summary",
              paragraphs: [
                "Water main upgrade budget is 145000 CAD.",
                "Reviewed locally from source-brief.docx.",
              ],
            }),
            source: "openai",
          },
        ],
      },
    ]);

    const origAcquire = bridge.acquireWarmLlamaSession.bind(bridge);
    bridge.acquireWarmLlamaSession = async () => ({
      runtime: mockRuntime,
      runLoopFn: runLocalAgentToolLoop,
      maxOutputTokens: 1024,
      signal: new AbortController().signal,
      release: () => {},
    });

    const events = [];
    let taskRes;
    try {
      taskRes = await coordinator.runTask(
        {
          id: "live-loop-word-1",
          prompt: "Read source-brief.docx and draft summary-report.docx.",
          shortcut: "word",
          locale: "en",
          selectedFiles: [],
          outputDirectory: approvedDir,
        },
        (ev) => events.push(ev),
      );
    } finally {
      bridge.acquireWarmLlamaSession = origAcquire;
    }

    assert.equal(taskRes.status, "completed", taskRes.errorMessage);
    assert.ok(taskRes.preview);
    assert.equal(taskRes.preview.kind, "docx");
    assert.equal(taskRes.preview.title, "Maple Avenue Summary");
    assert.ok(taskRes.preview.contentText.includes("145000 CAD"));

    // Verify live streaming & tool events arrived in order
    const phases = events.map((e) => e.phase);
    assert.ok(phases.includes("starting"), `Expected starting phase, got ${JSON.stringify(phases)}`);
    assert.ok(phases.includes("tool_call"), `Expected tool_call phase, got ${JSON.stringify(phases)}`);
    assert.ok(phases.includes("tool_result"), `Expected tool_result phase, got ${JSON.stringify(phases)}`);
    assert.ok(phases.includes("streaming"), `Expected streaming phase, got ${JSON.stringify(phases)}`);
    assert.ok(phases.includes("done"), `Expected done phase, got ${JSON.stringify(phases)}`);

    // Preview MUST NOT mutate targetDocx on disk before applyPreview
    assert.equal(Buffer.compare(fs.readFileSync(targetDocx), originalBytes), 0);

    // Apply preview -> writes exact LLM-proposed .docx + backup
    const receipt = await coordinator.applyPreview("live-loop-word-1", targetDocx);
    assert.ok(receipt.backupPath && fs.existsSync(receipt.backupPath));
    const written = await readDocx(targetDocx, guard);
    assert.ok(written.plainText.includes("145000 CAD"));
    assert.ok(written.plainText.includes("Maple Avenue Summary"));

    // 1-click Undo restores byte-identical original
    await coordinator.restoreRevision(receipt.revisionId);
    assert.equal(Buffer.compare(fs.readFileSync(targetDocx), originalBytes), 0);
  });

  it("halts immediately with needs_approval when local LLM emits external email_send tool call", async () => {
    const mockRuntime = makeMockStreamingRuntime([
      {
        tokens: ["Drafting approval request..."],
        toolCalls: [
          {
            id: "call_send_1",
            name: "email_send",
            arguments: {
              to: ["council@municipality.local"],
              subject: "External Send Test",
              body: "This must never send without explicit user confirmation.",
            },
            rawArguments: "{}",
            source: "openai",
          },
        ],
      },
    ]);

    const origAcquire = bridge.acquireWarmLlamaSession.bind(bridge);
    bridge.acquireWarmLlamaSession = async () => ({
      runtime: mockRuntime,
      runLoopFn: runLocalAgentToolLoop,
      maxOutputTokens: 512,
      signal: new AbortController().signal,
      release: () => {},
    });

    let taskRes;
    try {
      taskRes = await coordinator.runTask({
        id: "live-loop-approval-1",
        prompt: "Prepare a note for council.",
        shortcut: "email",
        locale: "en",
        selectedFiles: [],
        outputDirectory: approvedDir,
      });
    } finally {
      bridge.acquireWarmLlamaSession = origAcquire;
    }

    assert.equal(taskRes.status, "needs_approval");
    assert.ok(taskRes.preview?.pendingAction);
    assert.equal(taskRes.preview.pendingAction.actionType, "send_email");
  });
});
