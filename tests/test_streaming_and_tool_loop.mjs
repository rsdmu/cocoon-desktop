import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { nanbeigeAdapter } from "../packages/model-adapters/dist/index.js";
import {
  LlamaServerRuntime,
  findFileRecursively,
  postLoopbackSseChatCompletion,
} from "../packages/inference/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const WORKSPACE_ROOT = path.resolve(REPO_ROOT, "..");
const LIVE_MODEL_PATH = path.join(WORKSPACE_ROOT, "data", "models", "Nanbeige4.3-3B-Q4_K_M.gguf");
const LIVE_RUNTIME_ROOT = path.join(WORKSPACE_ROOT, "data", "runtime", "llama-b13171", "macos-arm64");
const LIVE_SERVER_BIN = fs.existsSync(LIVE_RUNTIME_ROOT)
  ? findFileRecursively(LIVE_RUNTIME_ROOT, "llama-server", 4)
  : null;

function startMockSseServer(handler) {
  return new Promise((resolve, reject) => {
    let reqIndex = 0;
    const server = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        let body = {};
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {}
        handler(body, res, req, reqIndex++);
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

const sseFrame = (res, payload) => res.write(`data: ${typeof payload === "string" ? payload : JSON.stringify(payload)}\n\n`);
const sseDelta = (res, delta, finishReason) =>
  sseFrame(res, { choices: [{ index: 0, delta, ...(finishReason ? { finish_reason: finishReason } : {}) }] });
describe("Streaming from llama-server", () => {
  it("1. streams SSE tokens in order, preserves split multi-byte UTF-8 French accents, reasoning, timings, and errors", async () => {
    const expectedText = "Résumé de la réunion : été, élève, forêt, à bientôt !";
    const mock = await startMockSseServer((body, res) => {
      if (body.forceError) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "context overflow test" } }));
        return;
      }
      assert.equal(body.stream, true);
      assert.deepEqual(body.stream_options, { include_usage: true });
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
      sseDelta(res, { role: "assistant", reasoning_content: "Analyse " });
      sseDelta(res, { reasoning_content: "du texte." });

      // Split raw TCP bytes directly inside multi-byte UTF-8 French accent sequences (é/è/ê/à)
      const bytes = Buffer.from(
        `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Résumé de la réunion : " } }] })}\n\n` +
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "été, élève, forêt, " } }] })}\n\n` +
          `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "à bientôt !" } }] })}\n\n`,
        "utf8",
      );
      const accentIdx = bytes.indexOf(0xc3);
      assert.ok(accentIdx > 0);
      res.write(bytes.subarray(0, accentIdx + 1));
      res.write(bytes.subarray(accentIdx + 1, accentIdx + 48));
      res.write(bytes.subarray(accentIdx + 48));

      sseDelta(res, {}, "stop");
      sseFrame(res, {
        choices: [],
        usage: { prompt_tokens: 42, completion_tokens: 18, total_tokens: 60 },
        timings: { prompt_n: 42, predicted_n: 18, prompt_ms: 84.5, predicted_ms: 210.2, predicted_per_token_ms: 11.68, prompt_per_second: 497.04, predicted_per_second: 85.63 },
      });
      sseFrame(res, "[DONE]");
      res.end();
    });

    try {
      const deltas = [];
      const reasoning = [];
      let accText = "";
      const raw = await postLoopbackSseChatCompletion(
        `${mock.url}/v1/chat/completions`,
        { model: "nanbeige", messages: [{ role: "user", content: "Bonjour" }] },
        { onToken: (d, acc) => { deltas.push(d); accText = acc; }, onReasoningToken: (d) => reasoning.push(d) },
      );

      assert.deepEqual(reasoning, ["Analyse ", "du texte."]);
      assert.equal(deltas.length, 3);
      assert.equal(accText, expectedText);
      assert.ok(!accText.includes("\uFFFD"));

      const norm = nanbeigeAdapter.normalizeCompletionResponse(raw);
      assert.equal(norm.content, expectedText);
      assert.equal(norm.reasoningContent, "Analyse du texte.");
      assert.equal(norm.finishReason, "stop");
      assert.equal(norm.usage?.promptTokens, 42);
      assert.equal(norm.usage?.completionTokens, 18);
      assert.equal(raw.timings?.predicted_per_second, 85.63);

      await assert.rejects(() => postLoopbackSseChatCompletion(`${mock.url}/v1/chat/completions`, { forceError: true }), /HTTP 500.*context overflow test/);
      await assert.rejects(() => postLoopbackSseChatCompletion("http://example.com/v1/chat/completions", {}), /non-loopback/);
    } finally {
      await mock.close();
    }
  });

  it("2. puts together tool calls that arrive in pieces", async () => {
    const mock = await startMockSseServer((_body, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
      sseDelta(res, { role: "assistant", tool_calls: [{ index: 0, id: "call_search_1", type: "function", function: { name: "docs_", arguments: "" } }] });
      sseDelta(res, { tool_calls: [{ index: 0, function: { name: "search", arguments: '{"query":' } }] });
      sseDelta(res, { tool_calls: [{ index: 0, function: { arguments: ' "budget municipal"' } }] });
      sseDelta(res, { tool_calls: [{ index: 0, function: { arguments: ', "locale": "fr"}' } }] }, "tool_calls");
      sseFrame(res, "[DONE]");
      res.end();
    });
    try {
      const raw = await postLoopbackSseChatCompletion(`${mock.url}/v1/chat/completions`, {});
      const [call] = nanbeigeAdapter.normalizeCompletionResponse(raw).toolCalls;
      assert.equal(call.name, "docs_search");
      assert.deepEqual(call.arguments, { query: "budget municipal", locale: "fr" });
    } finally {
      await mock.close();
    }
  });

  it("3. closes the connection when the person stops the answer", async () => {
    let serverSawClose = false;
    const mock = await startMockSseServer((_body, res) => {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
      res.on("close", () => { serverSawClose = true; });
      sseDelta(res, { role: "assistant", content: "Premier " });
      setTimeout(() => { if (!res.destroyed) sseDelta(res, { content: "morceau..." }); }, 20);
    });
    try {
      const stop = new AbortController();
      let received = 0;
      const answer = postLoopbackSseChatCompletion(`${mock.url}/v1/chat/completions`, {}, {
        signal: stop.signal,
        onToken: () => { received += 1; if (received === 2) stop.abort(new Error("User pressed Stop")); },
      });
      await assert.rejects(answer);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(received, 2);
      assert.equal(serverSawClose, true);
    } finally {
      await mock.close();
    }
  });

  it("4. streams from a real llama-server b13171", async (t) => {
    if (!LIVE_SERVER_BIN || !fs.existsSync(LIVE_MODEL_PATH)) {
      t.skip("Local llama-server b13171 binary or Nanbeige4.3-3B-Q4_K_M.gguf not present");
      return;
    }

    const runtime = new LlamaServerRuntime();
    try {
      const health = await runtime.start({
        binaryPath: LIVE_SERVER_BIN,
        modelPath: LIVE_MODEL_PATH,
        adapterId: "nanbeige-4.3",
        contextTokens: 4096,
        maxOutputTokens: 512,
        startupTimeoutMs: 120_000,
      });
      assert.equal(health.status, "ready");

      const liveDeltas = [];
      const streamRes = await runtime.streamChatCompletion({
        locale: "fr",
        messages: [
          { role: "system", content: nanbeigeAdapter.buildSystemPrompt("fr", "Réponds en deux phrases concises en français.") },
          { role: "user", content: "Confirme la réunion du budget municipal mardi à 10h00 en salle B." },
        ],
        maxTokens: 120,
        temperature: 0.2,
        seed: 42,
        chatTemplateKwargs: { enable_thinking: false },
        onToken: (delta) => liveDeltas.push(delta),
      });
      assert.ok(liveDeltas.length >= 2, `expected live token stream, got ${liveDeltas.length}`);
      assert.ok(streamRes.content.length >= 20);
      assert.ok(streamRes.timings.completionTokens > 0);
      assert.ok(streamRes.timings.tokensPerSecond > 0);
    } finally {
      await runtime.stop();
    }
  });
});
