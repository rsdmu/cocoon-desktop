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
  runLocalAgentToolLoop,
} from "../packages/inference/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const WORKSPACE_ROOT = path.resolve(REPO_ROOT, "..");
const LIVE_MODEL_PATH = path.join(WORKSPACE_ROOT, "data", "models", "Nanbeige4.3-3B-Q4_K_M.gguf");
const LIVE_RUNTIME_ROOT = path.join(WORKSPACE_ROOT, "data", "runtime", "llama-b13171", "macos-arm64");
const LIVE_SERVER_BIN = fs.existsSync(LIVE_RUNTIME_ROOT)
  ? findFileRecursively(LIVE_RUNTIME_ROOT, "llama-server", 4)
  : null;

const toolSchema = (name, description, properties, required) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});

const OFFICE_TOOLS = [
  toolSchema("docs_search", "Search local approved documents (read-only).", { query: { type: "string" }, locale: { type: "string" } }, ["query"]),
  toolSchema("word_create", "Propose creating a local Word (.docx) document for preview.", { path: { type: "string" }, title: { type: "string" }, paragraphs: { type: "array", items: { type: "string" } } }, ["path", "title", "paragraphs"]),
  toolSchema("email_send", "Send an external email (requires explicit approval).", { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" } }, ["to", "subject", "body"]),
];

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
const sseToolDelta = (res, id, name, args, finishReason) =>
  sseDelta(res, { role: "assistant", tool_calls: [{ index: 0, id, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, finishReason);

function createMockRuntime(baseUrl) {
  return {
    engineName: "mock-llama.cpp", engineVersion: "b13171-mock",
    start: async () => { throw new Error("unused"); }, stop: async () => {},
    health: async () => { throw new Error("unused"); }, cancelActiveRequest: () => false, isRunning: () => true,
    chatCompletion(req) { return this.streamChatCompletion(req); },
    async streamChatCompletion(req) {
      const started = Date.now();
      const payload = nanbeigeAdapter.buildChatPayload({
        model: "mock.gguf", messages: req.messages, tools: req.tools, toolChoice: req.toolChoice,
        maxTokens: req.maxTokens, temperature: req.temperature, stream: true, chatTemplateKwargs: req.chatTemplateKwargs,
      });
      const rawJson = await postLoopbackSseChatCompletion(`${baseUrl}/v1/chat/completions`, payload, {
        signal: req.signal, onToken: req.onToken, onReasoningToken: req.onReasoningToken,
      });
      const norm = nanbeigeAdapter.normalizeCompletionResponse(rawJson);
      const t = rawJson.timings ?? {};
      return {
        ...norm, model: "mock.gguf", adapterId: nanbeigeAdapter.id, executionMode: "cpu", rawResponse: rawJson,
        timings: {
          promptTokens: t.prompt_n ?? norm.usage?.promptTokens ?? 0, completionTokens: t.predicted_n ?? norm.usage?.completionTokens ?? 0,
          promptMs: t.prompt_ms ?? 10, predictedMs: t.predicted_ms ?? 20, promptTokensPerSecond: t.prompt_per_second ?? 100,
          tokensPerSecond: t.predicted_per_second ?? 50, ttftMs: (t.prompt_ms ?? 10) + (t.predicted_per_token_ms ?? 1),
          totalDurationMs: Math.max(1, Date.now() - started),
        },
      };
    },
  };
}

describe("Item 2 Core: Live SSE Token Streaming & Multi-Turn Local Agentic Tool Loop", () => {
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

  it("2. runs 2-turn loop: 4-frame chunked tool_calls -> docs_search -> streamed tokens + word_create preview proposal", async () => {
    const requests = [];
    const mock = await startMockSseServer((body, res, _req, reqIdx) => {
      requests.push(body);
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
      if (reqIdx === 0) {
        sseDelta(res, { role: "assistant", tool_calls: [{ index: 0, id: "call_search_1", type: "function", function: { name: "docs_", arguments: "" } }] });
        sseDelta(res, { tool_calls: [{ index: 0, function: { name: "search", arguments: '{"query":' } }] });
        sseDelta(res, { tool_calls: [{ index: 0, function: { arguments: ' "budget municipal"' } }] });
        sseDelta(res, { tool_calls: [{ index: 0, function: { arguments: ', "locale": "fr"}' } }] }, "tool_calls");
        sseFrame(res, "[DONE]");
        res.end();
        return;
      }
      sseDelta(res, { role: "assistant", content: "J'ai trouvé " });
      sseDelta(res, { content: "l'excédent de 45 000 €." });
      sseToolDelta(res, "call_word_1", "word_create", { path: "synthese-budget.docx", title: "Synthèse Budget", paragraphs: ["Excédent : 45 000 €."] }, "tool_calls");
      sseFrame(res, "[DONE]");
      res.end();
    });

    try {
      const events = [];
      let diskWrites = 0;
      const result = await runLocalAgentToolLoop({
        runtime: createMockRuntime(mock.url),
        requestId: "req-multi-turn-1",
        locale: "fr",
        systemPrompt: "Tu es Cocoon.",
        userPrompt: "Cherche le budget municipal puis prépare un rapport Word.",
        tools: OFFICE_TOOLS,
        onEvent: (ev) => events.push(ev),
        executeTool: async (toolCall) => {
          if (toolCall.name === "docs_search") {
            assert.equal(toolCall.arguments.query, "budget municipal");
            return { kind: "tool_result", output: { hits: [{ file: "budget-2026.docx", excerpt: "Excédent : 45 000 €." }] }, summary: "1 document trouvé" };
          }
          if (toolCall.name === "word_create") {
            return { kind: "preview_proposal", toolName: "word_create", arguments: toolCall.arguments, summary: `Aperçu Word : ${toolCall.arguments.path}` };
          }
          diskWrites += 1;
          throw new Error(`Unexpected tool ${toolCall.name}`);
        },
      });

      assert.equal(result.status, "preview_ready");
      assert.equal(result.turnsExecuted, 2);
      assert.equal(requests.length, 2);
      assert.equal(diskWrites, 0);
      assert.equal(fs.existsSync(path.join(REPO_ROOT, "synthese-budget.docx")), false);

      const toolMsg = requests[1].messages.find((m) => m.role === "tool");
      assert.equal(toolMsg?.tool_call_id, "call_search_1");
      assert.ok(toolMsg?.content.includes("45 000 €"));

      assert.equal(result.proposedToolAction?.toolName, "word_create");
      assert.equal(result.proposedToolAction?.arguments.path, "synthese-budget.docx");
      assert.equal(result.content, "J'ai trouvé l'excédent de 45 000 €.");

      const phases = events.map((e) => e.phase);
      for (const p of ["starting", "thinking", "tool_call", "tool_result", "streaming", "finalizing", "done"]) {
        assert.ok(phases.includes(p), `missing phase ${p}`);
      }
      assert.equal(events.filter((e) => e.phase === "streaming").at(-1)?.accumulatedText, result.content);
    } finally {
      await mock.close();
    }
  });

  it("3. halts immediately with approvalRequired on email_send and NEVER runs further turns", async () => {
    let requestCount = 0;
    const mock = await startMockSseServer((_body, res) => {
      requestCount += 1;
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
      sseToolDelta(res, "call_email_1", "email_send", { to: "claire@example.org", subject: "Budget", body: "Bonjour" }, "tool_calls");
      sseFrame(res, "[DONE]");
      res.end();
    });

    try {
      const result = await runLocalAgentToolLoop({
        runtime: createMockRuntime(mock.url),
        requestId: "req-approval-1",
        locale: "en",
        systemPrompt: "You are Cocoon.",
        userPrompt: "Send the budget email to Claire.",
        tools: OFFICE_TOOLS,
        executeTool: async (tc) => ({
          kind: "approval_required",
          toolName: tc.name,
          arguments: tc.arguments,
          reason: "Sending an external email requires explicit user approval.",
        }),
      });

      assert.equal(result.status, "approval_required");
      assert.equal(requestCount, 1);
      assert.equal(result.turnsExecuted, 1);
      assert.equal(result.approvalRequired?.toolName, "email_send");
      assert.equal(result.approvalRequired?.arguments.to, "claire@example.org");
      assert.equal(result.proposedToolAction, undefined);
    } finally {
      await mock.close();
    }
  });

  it("4. aborts HTTP socket cleanly on mid-stream AbortController cancellation", async () => {
    let serverSawClose = false;
    let keepOpenTimer = null;
    const mock = await startMockSseServer((_body, res, req) => {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
      const onClose = () => { serverSawClose = true; if (keepOpenTimer) clearTimeout(keepOpenTimer); };
      req.on("close", onClose);
      res.on("close", onClose);
      sseDelta(res, { role: "assistant", content: "Premier " });
      setTimeout(() => { if (!res.destroyed) sseDelta(res, { content: "morceau..." }); }, 20);
      keepOpenTimer = setTimeout(() => { if (!res.destroyed) res.end(); }, 15_000);
      keepOpenTimer.unref();
    });

    try {
      const abortController = new AbortController();
      const events = [];
      let streamCount = 0;
      const result = await runLocalAgentToolLoop({
        runtime: createMockRuntime(mock.url),
        requestId: "req-cancel-1",
        locale: "fr",
        systemPrompt: "Tu es Cocoon.",
        userPrompt: "Écris un long texte.",
        tools: OFFICE_TOOLS,
        signal: abortController.signal,
        onEvent: (ev) => {
          events.push(ev);
          if (ev.phase === "streaming" && ++streamCount === 2) abortController.abort(new Error("User pressed Stop"));
        },
        executeTool: async () => { throw new Error("Tool must never run after abort"); },
      });

      await new Promise((r) => setTimeout(r, 40));
      assert.equal(result.status, "cancelled");
      assert.equal(streamCount, 2);
      assert.equal(serverSawClose, true);
      assert.ok(events.some((e) => e.phase === "error"));
    } finally {
      await mock.close();
    }
  });

  it("5. runs REAL live LlamaServerRuntime.streamChatCompletion + 2-turn runLocalAgentToolLoop on llama-server b13171", async (t) => {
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

      const liveEvents = [];
      const loopRes = await runLocalAgentToolLoop({
        runtime,
        requestId: "live-loop-1",
        locale: "en",
        systemPrompt: nanbeigeAdapter.buildSystemPrompt("en", "You MUST first call docs_search to look up facts, then cite the exact figure."),
        userPrompt: 'Call docs_search with query "Q3 municipal surplus" right now, then report the exact amount found.',
        tools: OFFICE_TOOLS.slice(0, 2),
        maxTurns: 3,
        maxTokens: 256,
        temperature: 0.1,
        seed: 42,
        chatTemplateKwargs: { enable_thinking: false },
        onEvent: (ev) => liveEvents.push(ev),
        executeTool: async (toolCall) => {
          if (toolCall.name === "docs_search") {
            return {
              kind: "tool_result",
              output: { matches: [{ file: "Q3-municipal-budget.docx", excerpt: "Confirmed Q3 municipal surplus is 128,500 EUR." }] },
              summary: "Found Q3-municipal-budget.docx",
            };
          }
          return { kind: "preview_proposal", toolName: toolCall.name, arguments: toolCall.arguments, summary: `Preview ready for ${toolCall.name}` };
        },
      });

      assert.ok(loopRes.status === "completed" || loopRes.status === "preview_ready", `status=${loopRes.status}`);
      assert.ok(loopRes.turnsExecuted >= 2, `expected >= 2 turns, got ${loopRes.turnsExecuted}`);
      assert.ok(loopRes.toolTranscript.some((e) => e.toolCall.name === "docs_search" && e.outcome.kind === "tool_result"));
      const mentionsFigure = loopRes.content.includes("128,500") || loopRes.content.includes("128 500") || JSON.stringify(loopRes.proposedToolAction ?? {}).includes("128");
      assert.ok(mentionsFigure, `expected retrieved figure 128,500; got: ${loopRes.content}`);
      assert.ok(liveEvents.some((e) => e.phase === "tool_call"));
      assert.ok(liveEvents.some((e) => e.phase === "tool_result"));
      assert.ok(liveEvents.some((e) => e.phase === "done"));
    } finally {
      await runtime.stop();
    }
  });
});
