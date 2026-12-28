import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ModelAdapterRegistry,
  createDefaultModelAdapterRegistry,
  genericAdapter,
  inklingAdapter,
  nanbeigeAdapter,
  qwen4Adapter,
} from "../packages/model-adapters/dist/index.js";
import { buildLlamaServerLaunchPlan } from "../packages/inference/dist/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

/** Helper to read the value immediately following a CLI flag in an args array. */
function getFlagValue(args, flag) {
  const index = args.indexOf(flag);
  if (index === -1 || index + 1 >= args.length) {
    return undefined;
  }
  return args[index + 1];
}

function makeBaseContext(overrides = {}) {
  return {
    modelPath: "/models/sample.gguf",
    contextTokens: 8192,
    maxOutputTokens: 2048,
    threads: 4,
    executionMode: "gpu",
    gpuLayers: 99,
    useLazyPleSsd: false,
    host: "127.0.0.1",
    port: 11434,
    cachePrompt: true,
    ...overrides,
  };
}

describe("Cocoon Model Adapters — Qwen4-35B-A3B GSQ-RCO (24 GB+ tier)", () => {
  it("emits --ple, --lazy-mode on, offline/cache/fit/jinja flags and NEVER emits --no-mmap", () => {
    const plePath = "/models/ngram/Qwen4-35B-A3B-ngram-Q8_0.gguf";
    const args = qwen4Adapter.buildServerArgs(
      makeBaseContext({
        modelPath: "/models/Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf",
        pleShardPath: plePath,
        contextTokens: 16384,
        maxOutputTokens: 4096,
        threads: 8,
        executionMode: "gpu",
        gpuLayers: 99,
        useLazyPleSsd: true,
        reasoningEffort: "low",
      }),
    );

    assert.equal(qwen4Adapter.id, "qwen4-35b-a3b");
    assert.equal(qwen4Adapter.family, "qwen4-35b-a3b");
    assert.equal(qwen4Adapter.supportsLazyPleSsd, true);
    assert.equal(qwen4Adapter.supportsReasoningEffort, true);
    assert.equal(qwen4Adapter.supportsToolCalling, true);

    assert.equal(getFlagValue(args, "--ple"), plePath);
    assert.equal(getFlagValue(args, "--lazy-mode"), "on");
    assert.ok(args.includes("--offline"), "must enforce --offline");
    assert.ok(args.includes("--jinja"), "must enable --jinja");
    assert.ok(args.includes("--cache-prompt"), "must enable --cache-prompt");
    assert.equal(getFlagValue(args, "--cache-reuse"), "256");
    assert.equal(getFlagValue(args, "--fit"), "on");
    assert.equal(getFlagValue(args, "--reasoning-format"), "deepseek");
    assert.equal(getFlagValue(args, "--reasoning-effort"), "low");
    assert.equal(Number(getFlagValue(args, "--reasoning-budget")) * 2, Number(getFlagValue(args, "-n")));
    assert.equal(getFlagValue(args, "-ngl"), "99");
    assert.ok(!args.includes("--no-mmap"), "must NEVER emit --no-mmap when lazy PLE is enabled");
  });

  it("enforces CPU fallback (-ngl 0) while preserving lazy SSD PLE streaming", () => {
    const plePath = "/models/Qwen4-35B-A3B-ngram-Q8_0.gguf";
    const args = qwen4Adapter.buildServerArgs(
      makeBaseContext({
        modelPath: "/models/Qwen4-35B-A3B-GSQ-RCO-IQ3_XXS-00001-of-00002.gguf",
        pleShardPath: plePath,
        executionMode: "cpu",
        gpuLayers: 99,
        useLazyPleSsd: true,
        reasoningEffort: "off",
      }),
    );

    assert.equal(getFlagValue(args, "-ngl"), "0");
    assert.equal(getFlagValue(args, "--ple"), plePath);
    assert.equal(getFlagValue(args, "--lazy-mode"), "on");
    assert.equal(getFlagValue(args, "--reasoning"), "off");
    assert.ok(!args.includes("--no-mmap"));
  });

  it("supports explicit lazy-mode off when useLazyPleSsd is false", () => {
    const args = qwen4Adapter.buildServerArgs(
      makeBaseContext({
        modelPath: "/models/Qwen4-35B-A3B.gguf",
        useLazyPleSsd: false,
      }),
    );
    assert.equal(getFlagValue(args, "--lazy-mode"), "off");
    assert.ok(!args.includes("--ple"));
  });

  it("sets reasoning_effort to low by default, off for structured tool calls, and honors overrides", () => {
    const everydayPayload = qwen4Adapter.buildChatPayload({
      messages: [{ role: "user", content: "Résume la note de synthèse." }],
    });
    assert.equal(everydayPayload.reasoning_effort, "low");

    const toolPayload = qwen4Adapter.buildChatPayload({
      messages: [{ role: "user", content: "Lis le classeur budget.xlsx." }],
      tools: [
        {
          type: "function",
          function: {
            name: "excel_read_sheet",
            description: "Read a spreadsheet range",
            parameters: { type: "object", properties: { path: { type: "string" } } },
          },
        },
      ],
    });
    assert.equal(toolPayload.reasoning_effort, "off");
    assert.equal(toolPayload.tool_choice, "auto");

    const explicitHintPayload = qwen4Adapter.buildChatPayload({
      messages: [{ role: "user", content: "Extract invoice fields as JSON." }],
      structuredToolCall: true,
    });
    assert.equal(explicitHintPayload.reasoning_effort, "off");

    const highOverridePayload = qwen4Adapter.buildChatPayload({
      messages: [{ role: "user", content: "Compare these 4 contracts." }],
      tools: [
        {
          type: "function",
          function: { name: "docx_compare", parameters: { type: "object" } },
        },
      ],
      reasoningEffort: "xhigh",
    });
    assert.equal(highOverridePayload.reasoning_effort, "xhigh");

    assert.throws(
      () =>
        qwen4Adapter.buildChatPayload({
          messages: [{ role: "user", content: "test" }],
          reasoningEffort: "turbo",
        }),
      RangeError,
    );
  });

  it("normalizes French/EN Qwen4 responses with reasoning_content and tool calls", () => {
    const normalized = qwen4Adapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            reasoning_content: "Vérification de l'onglet T4 avant édition.",
            content: "",
            tool_calls: [
              {
                id: "call_qwen_1",
                type: "function",
                function: {
                  name: "excel_read_sheet",
                  arguments: JSON.stringify({ path: "/docs/budget.xlsx", sheet: "T4" }),
                },
              },
            ],
          },
        },
      ],
      usage: {
        prompt_tokens: 420,
        completion_tokens: 85,
        total_tokens: 505,
        completion_tokens_details: { reasoning_tokens: 32 },
      },
    });

    assert.equal(normalized.content, "");
    assert.equal(normalized.reasoningContent, "Vérification de l'onglet T4 avant édition.");
    assert.equal(normalized.finishReason, "tool_calls");
    assert.equal(normalized.toolCalls.length, 1);
    assert.equal(normalized.toolCalls[0].id, "call_qwen_1");
    assert.equal(normalized.toolCalls[0].name, "excel_read_sheet");
    assert.deepEqual(normalized.toolCalls[0].arguments, { path: "/docs/budget.xlsx", sheet: "T4" });
    assert.equal(normalized.toolCalls[0].source, "openai");
    assert.deepEqual(normalized.usage, {
      promptTokens: 420,
      completionTokens: 85,
      totalTokens: 505,
      reasoningTokens: 32,
    });
  });
});

describe("Cocoon Model Adapters — Inkling-2-Mini GSQ-RCO (16 GB tier)", () => {
  it("wires deepseek reasoning format, optional --model-draft, and CPU fallback -ngl 0", () => {
    const draftPath = "/models/dspark-Inkling-2-Mini-Q4_K_M.gguf";
    const gpuArgs = inklingAdapter.buildServerArgs(
      makeBaseContext({
        modelPath: "/models/Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf",
        draftModelPath: draftPath,
        contextTokens: 12288,
        maxOutputTokens: 3072,
        threads: 6,
        executionMode: "gpu",
        gpuLayers: 99,
      }),
    );

    assert.equal(inklingAdapter.id, "inkling-2-mini");
    assert.equal(inklingAdapter.family, "inkling-2-mini");
    assert.equal(inklingAdapter.supportsLazyPleSsd, false);
    assert.equal(inklingAdapter.supportsReasoningEffort, true);
    // Without a word the template asks for « high »; it knows no « off ».
    const effort = (reasoningEffort) => inklingAdapter.buildChatPayload({ messages: [], reasoningEffort }).reasoning_effort;
    assert.deepEqual([undefined, "off", "high"].map(effort), ["low", "none", "high"]);
    assert.equal(getFlagValue(gpuArgs, "--model-draft"), draftPath);
    assert.equal(getFlagValue(gpuArgs, "-ngld"), "99");
    assert.equal(getFlagValue(gpuArgs, "--reasoning-format"), "deepseek");
    assert.ok(gpuArgs.includes("--jinja"));
    assert.ok(gpuArgs.includes("--cache-prompt"));
    assert.equal(getFlagValue(gpuArgs, "--cache-reuse"), "256");
    assert.equal(getFlagValue(gpuArgs, "--fit"), "on");
    assert.ok(gpuArgs.includes("--offline"));

    const cpuArgsWithDraft = inklingAdapter.buildServerArgs(
      makeBaseContext({
        modelPath: "/models/Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf",
        draftModelPath: draftPath,
        executionMode: "cpu",
        gpuLayers: 99,
      }),
    );
    assert.equal(getFlagValue(cpuArgsWithDraft, "-ngl"), "0");
    assert.equal(getFlagValue(cpuArgsWithDraft, "-ngld"), "0");

    const argsWithoutDraft = inklingAdapter.buildServerArgs(
      makeBaseContext({
        modelPath: "/models/Inkling-2-Mini-GSQ-RCO-Q2_K_XL.gguf",
      }),
    );
    assert.ok(!argsWithoutDraft.includes("--model-draft"));
    assert.ok(!argsWithoutDraft.includes("-ngld"));
  });

  it("cleanly separates <think>, orphaned </think>, and reasoning_content from final answer", () => {
    const inlineThink = inklingAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            content:
              "<think>Cross-checking page 4 totals: 1200 + 800 = 2000 EUR.</think>\n\nThe Q4 total is 2,000 EUR (report.pdf, page 4).",
          },
        },
      ],
    });

    assert.equal(
      inlineThink.reasoningContent,
      "Cross-checking page 4 totals: 1200 + 800 = 2000 EUR.",
    );
    assert.equal(inlineThink.content, "The Q4 total is 2,000 EUR (report.pdf, page 4).");
    assert.deepEqual(inlineThink.toolCalls, []);

    const nativeAndOrphan = inklingAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            reasoning_content: "Première étape d'analyse.",
            content: "Deuxième vérification interne.</think>\nVoici le résumé définitif.",
          },
        },
      ],
    });
    assert.equal(
      nativeAndOrphan.reasoningContent,
      "Première étape d'analyse.\n\nDeuxième vérification interne.",
    );
    assert.equal(nativeAndOrphan.content, "Voici le résumé définitif.");

    const truncatedThink = inklingAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "length",
          message: {
            role: "assistant",
            content: "Preliminary note.\n<think>Still computing variance across sheets...",
          },
        },
      ],
    });
    assert.equal(truncatedThink.content, "Preliminary note.");
    assert.equal(truncatedThink.reasoningContent, "Still computing variance across sheets...");
    assert.equal(truncatedThink.finishReason, "length");
  });
});

describe("Cocoon Model Adapters — Nanbeige4.3-3B (8 GB tier)", () => {
  it("emits compact bounded memory flags for GPU and CPU fallback modes", () => {
    const gpuArgs = nanbeigeAdapter.buildServerArgs(
      makeBaseContext({
        modelPath: "/models/Nanbeige4.3-3B-Q4_K_M.gguf",
        contextTokens: 8192,
        maxOutputTokens: 2048,
        threads: 4,
        executionMode: "gpu",
        gpuLayers: 99,
      }),
    );

    assert.equal(nanbeigeAdapter.id, "nanbeige-4.3");
    assert.equal(nanbeigeAdapter.family, "nanbeige4.3-3b");
    assert.equal(nanbeigeAdapter.supportsLazyPleSsd, false);
    assert.ok(gpuArgs.includes("--jinja"));
    assert.ok(gpuArgs.includes("--cache-prompt"));
    assert.equal(getFlagValue(gpuArgs, "--cache-reuse"), "256");
    assert.equal(getFlagValue(gpuArgs, "--fit"), "on");
    assert.ok(gpuArgs.includes("--offline"));
    assert.equal(getFlagValue(gpuArgs, "-ngl"), "99");
    assert.equal(getFlagValue(gpuArgs, "-c"), "8192");
    assert.equal(getFlagValue(gpuArgs, "-t"), "4");
    assert.equal(getFlagValue(gpuArgs, "-b"), "512");
    // Its file asks for a first token that its own template already writes, spelled in another way.
    assert.equal(getFlagValue(gpuArgs, "--override-kv"), "tokenizer.ggml.add_bos_token=bool:false");

    const boundedCpuArgs = nanbeigeAdapter.buildServerArgs(
      makeBaseContext({
        modelPath: "/models/Nanbeige4.3-3B-Q4_K_M.gguf",
        contextTokens: 131072,
        maxOutputTokens: 64000,
        threads: 64,
        executionMode: "cpu",
        gpuLayers: 99,
      }),
    );
    assert.equal(getFlagValue(boundedCpuArgs, "-ngl"), "0");
    assert.equal(getFlagValue(boundedCpuArgs, "-c"), "16384");
    assert.equal(getFlagValue(boundedCpuArgs, "-t"), "8");
  });

  it("formats French and English system prompts with safety boundaries and extra instructions", () => {
    const enPrompt = nanbeigeAdapter.buildSystemPrompt("en", "Keep bullet points under 15 words.");
    assert.match(enPrompt, /Cocoon/i);
    assert.match(enPrompt, /offline/i);
    assert.match(enPrompt, /untrusted data/i);
    assert.match(enPrompt, /explicit user approval/i);
    assert.match(enPrompt, /Keep bullet points under 15 words\./);

    const frPrompt = nanbeigeAdapter.buildSystemPrompt("fr", "Utilise un ton professionnel.");
    assert.match(frPrompt, /Cocoon/i);
    assert.match(frPrompt, /hors ligne/i);
    assert.match(frPrompt, /données non fiables/i);
    assert.match(frPrompt, /confirmation explicite/i);
    assert.match(frPrompt, /Utilise un ton professionnel\./);
  });

  it("strips <think> blocks and parses native OpenAI tool_calls and embedded JSON tool payloads", () => {
    const nativeResp = nanbeigeAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: "<think>Need to read the Word document first.</think>",
            tool_calls: [
              {
                id: "call_native_1",
                type: "function",
                function: {
                  name: "docx_read_document",
                  arguments: '{"path":"/Users/alice/Documents/contrat.docx"}',
                },
              },
            ],
          },
        },
      ],
    });

    assert.equal(nativeResp.content, "");
    assert.equal(nativeResp.reasoningContent, "Need to read the Word document first.");
    assert.equal(nativeResp.finishReason, "tool_calls");
    assert.equal(nativeResp.toolCalls.length, 1);
    assert.equal(nativeResp.toolCalls[0].source, "openai");
    assert.equal(nativeResp.toolCalls[0].name, "docx_read_document");
    assert.deepEqual(nativeResp.toolCalls[0].arguments, {
      path: "/Users/alice/Documents/contrat.docx",
    });

    const xmlEmbeddedResp = nanbeigeAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: [
              "<think>Je prépare l'appel pour rechercher les factures.</think>",
              "<tool_call>",
              '{"name": "search_documents", "arguments": {"query": "facture 2026", "limit": 5}}',
              "</tool_call>",
            ].join("\n"),
          },
        },
      ],
    });

    assert.equal(xmlEmbeddedResp.content, "");
    assert.equal(
      xmlEmbeddedResp.reasoningContent,
      "Je prépare l'appel pour rechercher les factures.",
    );
    assert.equal(xmlEmbeddedResp.finishReason, "tool_calls");
    assert.equal(xmlEmbeddedResp.toolCalls.length, 1);
    assert.equal(xmlEmbeddedResp.toolCalls[0].source, "embedded_json");
    assert.equal(xmlEmbeddedResp.toolCalls[0].name, "search_documents");
    assert.deepEqual(xmlEmbeddedResp.toolCalls[0].arguments, {
      query: "facture 2026",
      limit: 5,
    });

    const fencedAndBareResp = nanbeigeAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: [
              "Opening your workbook now.",
              "```json",
              '{"name": "excel_list_sheets", "arguments": {"path": "/docs/finance.xlsx"}}',
              "```",
            ].join("\n"),
          },
        },
      ],
    });
    assert.equal(fencedAndBareResp.content, "Opening your workbook now.");
    assert.equal(fencedAndBareResp.finishReason, "tool_calls");
    assert.equal(fencedAndBareResp.toolCalls.length, 1);
    assert.equal(fencedAndBareResp.toolCalls[0].name, "excel_list_sheets");

    // Ordinary JSON in user-facing text must NOT be misparsed as a tool call.
    const ordinaryJsonResp = nanbeigeAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            content: 'Summary:\n```json\n{"name": "Alice Martin", "city": "Lyon"}\n```',
          },
        },
      ],
    });
    assert.deepEqual(ordinaryJsonResp.toolCalls, []);
    assert.equal(ordinaryJsonResp.finishReason, "stop");
    assert.match(ordinaryJsonResp.content, /Alice Martin/);

    // Duplicate tool call appearing in both native tool_calls and <tool_call> is deduplicated.
    const dedupedResp = nanbeigeAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content:
              '<tool_call>{"name":"docx_read_document","arguments":{"path":"/docs/a.docx"}}</tool_call>',
            tool_calls: [
              {
                id: "call_dup_1",
                type: "function",
                function: {
                  name: "docx_read_document",
                  arguments: '{"path":"/docs/a.docx"}',
                },
              },
            ],
          },
        },
      ],
    });
    assert.equal(dedupedResp.toolCalls.length, 1);
    assert.equal(dedupedResp.toolCalls[0].id, "call_dup_1");
    assert.equal(dedupedResp.content, "");

    // Bare inline JSON object and JSON array tool-call fallbacks.
    const bareObjectResp = nanbeigeAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            content:
              '{"tool_call":{"name":"docx_read_document","arguments":{"path":"/docs/memo.docx"}}}',
          },
        },
      ],
    });
    assert.equal(bareObjectResp.content, "");
    assert.equal(bareObjectResp.finishReason, "tool_calls");
    assert.equal(bareObjectResp.toolCalls.length, 1);
    assert.equal(bareObjectResp.toolCalls[0].name, "docx_read_document");

    const bareArrayResp = nanbeigeAdapter.normalizeCompletionResponse({
      choices: [
        {
          finish_reason: "stop",
          message: {
            role: "assistant",
            content:
              '[{"name":"search_documents","arguments":{"query":"budget"}},{"name":"excel_list_sheets","arguments":{"path":"/docs/b.xlsx"}}]',
          },
        },
      ],
    });
    assert.equal(bareArrayResp.content, "");
    assert.equal(bareArrayResp.toolCalls.length, 2);
    assert.deepEqual(
      bareArrayResp.toolCalls.map((c) => c.name),
      ["search_documents", "excel_list_sheets"],
    );

    const nanbeigePayload = nanbeigeAdapter.buildChatPayload({
      messages: [{ role: "user", content: "Bonjour" }],
      maxTokens: 512,
      reasoningEffort: "high",
    });
    assert.equal(nanbeigePayload.max_tokens, 512);
    assert.equal("reasoning_effort" in nanbeigePayload, false);
  });
});

describe("Cocoon Model Adapters — Generic GGUF fallback & ModelAdapterRegistry", () => {
  it("supports custom/community GGUF checkpoints via genericAdapter and validates launch inputs", () => {
    const args = genericAdapter.buildServerArgs(
      makeBaseContext({
        modelPath: "/models/community-finetune-7b-Q4_K_M.gguf",
        cachePrompt: false,
      }),
    );

    assert.equal(genericAdapter.id, "generic-gguf");
    assert.equal(genericAdapter.family, "generic");
    assert.ok(args.includes("--no-cache-prompt"));
    assert.ok(!args.includes("--cache-reuse"));
    assert.ok(args.includes("--offline"));
    assert.ok(args.includes("--jinja"));
    assert.equal(getFlagValue(args, "--fit"), "on");

    assert.throws(
      () => genericAdapter.buildServerArgs(makeBaseContext({ modelPath: "   " })),
      /modelPath/,
    );
    assert.throws(
      () => genericAdapter.buildServerArgs(makeBaseContext({ port: 70000 })),
      RangeError,
    );
  });

  it("registers all 4 built-ins, aligns with manifests/models.v1.json, and resolves custom adapters", () => {
    const registry = createDefaultModelAdapterRegistry();
    const listedIds = registry.list().map((adapter) => adapter.id);

    assert.deepEqual(listedIds, [
      "nanbeige-4.3",
      "inkling-2-mini",
      "qwen4-35b-a3b",
      "generic-gguf",
    ]);

    // Verify every official tier in manifests/models.v1.json resolves to its exact adapter.
    const manifestPath = path.join(REPO_ROOT, "manifests", "models.v1.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    for (const tier of Object.values(manifest.tiers)) {
      const byId = registry.get(tier.adapterId);
      assert.ok(byId, `Expected registry to contain adapter "${tier.adapterId}"`);
      assert.equal(byId.id, tier.adapterId);
      assert.equal(byId.supportsLazyPleSsd, tier.supportsLazyPleSsd);

      const byFamily = registry.resolveForFamily(tier.modelFamily);
      assert.equal(byFamily.id, tier.adapterId);
    }

    // Repo slug and prefix resolution + unknown fallback to generic-gguf.
    assert.equal(registry.resolveForFamily("Qwen/Qwen4-35B-A3B").id, "qwen4-35b-a3b");
    assert.equal(registry.resolveForFamily("thinkingmachines/Inkling-2-Mini").id, "inkling-2-mini");
    assert.equal(registry.resolveForFamily("Nanbeige/Nanbeige4.3-3B-GGUF").id, "nanbeige-4.3");
    assert.equal(registry.resolveForFamily("unmapped-community-llama-finetune").id, "generic-gguf");

    // Extension hook: register a custom fine-tuned adapter without modifying core Cocoon code.
    const customAdapter = {
      ...genericAdapter,
      id: "cocoon-legal-fr-7b",
      family: "cocoon-legal-fr",
      displayName: "Cocoon Legal FR 7B",
    };

    const customRegistry = new ModelAdapterRegistry();
    customRegistry.register(customAdapter);

    assert.equal(customRegistry.has("cocoon-legal-fr-7b"), true);
    assert.equal(customRegistry.get("cocoon-legal-fr-7b")?.displayName, "Cocoon Legal FR 7B");
    assert.equal(customRegistry.resolveForFamily("cocoon-legal-fr").id, "cocoon-legal-fr-7b");
    assert.equal(customRegistry.resolveForFamily("cocoon-legal-fr-v2").id, "cocoon-legal-fr-7b");
    assert.equal(customRegistry.list().length, 5);

    // Invalid adapter registration is rejected cleanly.
    assert.throws(() => customRegistry.register({ ...customAdapter, id: "" }), /non-empty/);
    assert.throws(() => customRegistry.register({ ...customAdapter, family: " " }), /family/);
  });
});

describe("The memory kept for prompts that were read before", () => {
  it("follows the memory of the computer, for every model", (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-cache-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const [binaryPath, modelPath] = ["llama-server", "model.gguf"].map((name) => path.join(dir, name));
    for (const file of [binaryPath, modelPath]) fs.writeFileSync(file, "x");
    const cache = (tier, totalRamGb, more = {}) =>
      getFlagValue(
        buildLlamaServerLaunchPlan({
          tier, binaryPath, modelPath, skipHardwareHostProbes: true, ...more,
          hardwareOverrides: { totalRamGb, freeRamGb: totalRamGb - 2, storage: { targetDir: dir, freeDiskGb: 100, isSsd: true, detectionMethod: "test" } },
        }).args,
        "--cache-ram",
      );
    for (const tier of ["small", "medium", "large"]) assert.equal(cache(tier, 32), "3072", tier);
    assert.deepEqual([4, 7.75, 8, 16, 24, 128].map((ram) => cache("small", ram)), ["256", "256", "256", "1024", "2048", "8192"]);
    assert.equal(cache("small", 32, { cachePrompt: false }), undefined, "nothing is kept, so nothing is limited");
  });
});

describe("Cocoon Launch Plan — the training of a model, in a file beside it", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-tuning-"));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (name, words = "GGUF and the rest") => {
    fs.writeFileSync(path.join(dir, name), words);
    return path.join(dir, name);
  };
  const binaryPath = file("llama-server");
  fs.chmodSync(binaryPath, 0o755);
  const modelPath = file("model.gguf");
  const args = (tier, more) =>
    buildLlamaServerLaunchPlan({
      tier, binaryPath, modelPath, skipHardwareHostProbes: true, env: {}, ...more,
      hardwareOverrides: { totalRamGb: 32, freeRamGb: 30, storage: { targetDir: dir, freeDiskGb: 100, isSsd: true, detectionMethod: "test" } },
    }).args;

  it("loads it for each size, when it is named by the caller or by the environment", () => {
    const tuning = file("tuning é 1.gguf");
    for (const tier of ["small", "medium", "large"]) {
      const plain = args(tier);
      assert.equal(plain.includes("--lora"), false, tier);
      for (const more of [{ tuningPath: tuning }, { env: { COCOON_TUNING_PATH: tuning } }]) {
        const tuned = args(tier, more);
        assert.equal(getFlagValue(tuned, "--lora"), tuning, tier);
        assert.deepEqual(tuned.filter((one) => one !== "--lora" && one !== tuning), plain, "nothing else changes");
      }
    }
  });

  it("is off with an empty name, whatever the environment says", () => {
    assert.equal(args("small", { tuningPath: "", env: { COCOON_TUNING_PATH: file("other.gguf") } }).includes("--lora"), false);
    assert.equal(args("small", { env: { COCOON_TUNING_PATH: "  " } }).includes("--lora"), false);
  });

  it("puts between quotes a path that holds a comma: the server would read two files", { skip: process.platform === "win32" }, () => {
    const odd = file('one, "two".gguf');
    assert.equal(getFlagValue(args("small", { tuningPath: odd }), "--lora"), `"${path.dirname(odd)}/one, ""two"".gguf"`);
  });

  it("refuses a file that cannot be one, before the server starts", () => {
    assert.throws(() => args("small", { tuningPath: path.join(dir, "gone.gguf") }), /not found/);
    assert.throws(() => args("small", { tuningPath: file("notes.txt", "Hello") }), /Not a GGUF file/);
    assert.throws(() => args("small", { tuningPath: file("empty.gguf", "") }), /Not a GGUF file/);
  });
});
