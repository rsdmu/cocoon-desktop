import { detectHardware, type MemoryCheckResult } from "@cocoon/hardware";
import { defaultModelAdapterRegistry } from "@cocoon/model-adapters";
import type {
  BenchmarkCompatibilityCheck,
  BenchmarkReport,
  ChatCompletionResult,
  InferenceRuntime,
  RuntimeHealth,
  RuntimeStartOptions,
  ToolDefinition,
} from "./runtimeInterface.js";

/**
 * Realistic Cocoon office tool definitions used by the built-in structured
 * tool-calling compatibility check inside {@link runRuntimeBenchmark}.
 */
export const BENCHMARK_OFFICE_TOOLS: readonly ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "word_create",
      description:
        "Create a new local Word (.docx) document inside an approved folder with a title and body paragraphs.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Target output filename or path ending with .docx",
          },
          title: {
            type: "string",
            description: "Document heading title",
          },
          paragraphs: {
            type: "array",
            items: { type: "string" },
            description: "Ordered list of plain-text paragraphs",
          },
        },
        required: ["path", "title", "paragraphs"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "excel_evaluate_formulas",
      description:
        "Inspect an Excel (.xlsx) workbook sheet and evaluate or verify spreadsheet formulas.",
      parameters: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "Path to the .xlsx workbook",
          },
          sheet: {
            type: "string",
            description: "Worksheet name to inspect",
          },
        },
        required: ["path", "sheet"],
      },
    },
  },
];

export interface BenchmarkRunOptions {
  /** Start options forwarded to `runtime.start(...)` if the runtime is not yet running. */
  startOptions?: RuntimeStartOptions;
  /** Whether to leave the runtime running after the benchmark finishes (defaults to `false` when started by the benchmarker). */
  keepRunningAfterBenchmark?: boolean;
  /** Maximum output tokens for benchmark turns (defaults to `512` to accommodate reasoning models cleanly). */
  maxTokens?: number;
  /** Per-turn request timeout in milliseconds (defaults to `180_000`). */
  timeoutMs?: number;
  /** Deterministic RNG seed for reproducible benchmarking (defaults to `42`). */
  seed?: number;
}

const FRENCH_MARKERS = [
  "bonjour",
  "madame",
  "monsieur",
  "objet",
  "réunion",
  "reunion",
  "budget",
  "confirme",
  "confirmer",
  "mardi",
  "cordialement",
  "salutations",
  "merci",
  "équipe",
  "equipe",
  "projet",
  "mairie",
  "municipal",
];

function evaluateFrenchDraftingCheck(
  completion: ChatCompletionResult,
  latencyMs: number,
): BenchmarkCompatibilityCheck {
  const text = completion.content.trim();
  const lower = text.toLowerCase();
  const hasLeakedThinkTag = /<\/?(?:think|thought)>/i.test(text);
  const matchedMarkers = FRENCH_MARKERS.filter((marker) => lower.includes(marker));
  const hasFrenchAccents = /[éèêëàâùûîïôçœ]/i.test(text);
  const sufficientLength = text.length >= 60;

  const passed =
    sufficientLength &&
    !hasLeakedThinkTag &&
    (matchedMarkers.length >= 3 || (matchedMarkers.length >= 2 && hasFrenchAccents));

  const summary = passed
    ? `Valid French office draft (${text.length} chars, ${matchedMarkers.length} French markers matched).`
    : `French drafting check failed (len=${text.length}, markers=${matchedMarkers.length}, leakedThink=${hasLeakedThinkTag}).`;

  return {
    passed,
    latencyMs: Math.round(latencyMs * 100) / 100,
    summary,
    details: {
      charCount: text.length,
      matchedMarkers,
      hasFrenchAccents,
      hasLeakedThinkTag,
      finishReason: completion.finishReason,
      preview: text.slice(0, 240),
    },
  };
}

function evaluateStructuredToolCallCheck(
  completion: ChatCompletionResult,
  latencyMs: number,
): BenchmarkCompatibilityCheck {
  const allowedTools = new Set(["word_create", "excel_evaluate_formulas"]);
  const matchingCall = completion.toolCalls.find((call) => allowedTools.has(call.name));

  if (!matchingCall) {
    return {
      passed: false,
      latencyMs: Math.round(latencyMs * 100) / 100,
      summary: `No valid Cocoon office tool call parsed (got ${completion.toolCalls.length} tool calls).`,
      details: {
        toolCalls: completion.toolCalls,
        contentPreview: completion.content.slice(0, 240),
        finishReason: completion.finishReason,
      },
    };
  }

  const args = matchingCall.arguments;
  const hasNonEmptyArgs =
    typeof args === "object" && args !== null && Object.keys(args).length > 0;
  let schemaFieldsPresent = false;
  if (matchingCall.name === "word_create") {
    schemaFieldsPresent =
      typeof args.path === "string" &&
      args.path.trim().length > 0 &&
      typeof args.title === "string" &&
      args.title.trim().length > 0;
  } else if (matchingCall.name === "excel_evaluate_formulas") {
    schemaFieldsPresent =
      typeof args.path === "string" &&
      args.path.trim().length > 0 &&
      typeof args.sheet === "string" &&
      args.sheet.trim().length > 0;
  }

  const passed = hasNonEmptyArgs && schemaFieldsPresent;
  const summary = passed
    ? `Parsed valid "${matchingCall.name}" tool call (${matchingCall.source}) with structured JSON arguments.`
    : `Tool "${matchingCall.name}" called, but required schema arguments were incomplete.`;

  return {
    passed,
    latencyMs: Math.round(latencyMs * 100) / 100,
    summary,
    details: {
      toolName: matchingCall.name,
      source: matchingCall.source,
      arguments: matchingCall.arguments,
      totalToolCalls: completion.toolCalls.length,
      finishReason: completion.finishReason,
    },
  };
}

function maxRss(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.max(a, b);
}

function buildFallbackMemoryCheck(): MemoryCheckResult {
  return {
    fits: true,
    recommendedExecutionMode: "cpu",
    useLazyPleSsd: false,
    estimatedRamRequiredGb: 0,
    availableHeadroomGb: 0,
    warnings: [],
  };
}

/**
 * Executes Cocoon's built-in pre-flight memory check and real live runtime benchmark:
 * 1. Cold startup latency (ms) and hardware pre-flight validation
 * 2. French office drafting check + real prompt eval & generation tok/s + TTFT
 * 3. Structured JSON tool-calling check (`word_create` / `excel_evaluate_formulas`)
 * 4. Peak resident set size (RSS MiB) across all phases
 */
export async function runRuntimeBenchmark(
  runtime: InferenceRuntime,
  options: BenchmarkRunOptions = {},
): Promise<BenchmarkReport> {
  const startedByBench = !runtime.isRunning();
  const maxTokens = options.maxTokens ?? 1024;
  const timeoutMs = options.timeoutMs ?? 180_000;
  const seed = options.seed ?? 42;

  let initialHealth: RuntimeHealth;
  const coldStartBegin = Date.now();
  if (startedByBench) {
    initialHealth = await runtime.start(options.startOptions);
  } else {
    initialHealth = await runtime.health();
  }
  const measuredColdStartupMs =
    initialHealth.startupLatencyMs ?? Math.max(1, Date.now() - coldStartBegin);

  let peakRssMb: number | null = initialHealth.rssMemoryMb;
  const adapter =
    (initialHealth.adapterId
      ? defaultModelAdapterRegistry.get(initialHealth.adapterId)
      : undefined) ?? defaultModelAdapterRegistry.resolveForFamily("generic");

  try {
    // Compact 8 GB reasoning models (Nanbeige4.3-3B) support disabling verbose thinking via chat_template_kwargs
    // so office drafting and structured tool calls remain snappy even on CPU-only laptops.
    const fastTemplateKwargs =
      adapter.id === "nanbeige-4.3" ? { enable_thinking: false } : undefined;

    // 1. French office drafting check + throughput measurement
    const frenchSystemPrompt = adapter.buildSystemPrompt(
      "fr",
      "Rédige uniquement le courriel demandé en français clair et professionnel, sans texte hors sujet.",
    );
    const frenchStarted = Date.now();
    const frenchCompletion = await runtime.chatCompletion({
      locale: "fr",
      messages: [
        { role: "system", content: frenchSystemPrompt },
        {
          role: "user",
          content:
            "Rédige un court courriel professionnel en français à Madame Claire Tremblay " +
            "pour confirmer la réunion du budget municipal mardi à 10h00 en salle B. " +
            "Inclus un objet, une formule d'appel, un paragraphe concis et une formule de politesse.",
        },
      ],
      maxTokens,
      temperature: 0.3,
      seed,
      chatTemplateKwargs: fastTemplateKwargs,
      timeoutMs,
    });
    const frenchLatencyMs = Date.now() - frenchStarted;
    const frenchCheck = evaluateFrenchDraftingCheck(frenchCompletion, frenchLatencyMs);

    const midHealth = await runtime.health();
    peakRssMb = maxRss(peakRssMb, midHealth.rssMemoryMb);

    // 2. Structured JSON tool-calling check with realistic Cocoon office schemas
    const toolSystemPrompt = adapter.buildSystemPrompt(
      "en",
      "You have access to declared office tools. When the user asks to create a Word file, " +
        "call the word_create function directly with valid JSON arguments matching its schema.",
    );
    const toolStarted = Date.now();
    const toolCompletion = await runtime.chatCompletion({
      locale: "en",
      messages: [
        { role: "system", content: toolSystemPrompt },
        {
          role: "user",
          content:
            'Please call the word_create tool right now to create "rapport-q2.docx" ' +
            'with title "Bilan Q2" and paragraphs ["Budget respecté.", "Prochaine revue en octobre."].',
        },
      ],
      tools: [...BENCHMARK_OFFICE_TOOLS],
      toolChoice: "auto",
      structuredToolCall: true,
      chatTemplateKwargs: fastTemplateKwargs,
      maxTokens: Math.max(maxTokens, 512),
      temperature: 0.1,
      seed,
      timeoutMs,
    });
    const toolLatencyMs = Date.now() - toolStarted;
    const toolCheck = evaluateStructuredToolCallCheck(toolCompletion, toolLatencyMs);

    const endHealth = await runtime.health();
    peakRssMb = maxRss(peakRssMb, endHealth.rssMemoryMb);

    const hardware =
      endHealth.hardware ??
      initialHealth.hardware ??
      detectHardware({ targetDir: process.cwd() });
    const memoryCheck =
      endHealth.memoryCheck ?? initialHealth.memoryCheck ?? buildFallbackMemoryCheck();

    const promptTokens = frenchCompletion.timings.promptTokens;
    const completionTokens = frenchCompletion.timings.completionTokens;
    const promptTokensPerSecond = frenchCompletion.timings.promptTokensPerSecond;
    const tokensPerSecond = frenchCompletion.timings.tokensPerSecond;
    const ttftMs = frenchCompletion.timings.ttftMs;

    const overallPassed =
      memoryCheck.fits && frenchCheck.passed && toolCheck.passed;

    return {
      timestamp: new Date().toISOString(),
      engine: endHealth.engine,
      engineVersion: endHealth.engineVersion,
      modelPath: endHealth.modelPath ?? initialHealth.modelPath ?? "",
      modelFilename: endHealth.modelFilename ?? initialHealth.modelFilename ?? "",
      adapterId: endHealth.adapterId ?? adapter.id,
      tier: endHealth.tier,
      variantId: endHealth.variantId,
      executionMode: endHealth.executionMode,
      cpuFallbackTriggered: endHealth.cpuFallbackTriggered,
      useLazyPleSsd: endHealth.useLazyPleSsd,
      hardware,
      memoryCheck,
      coldStartupMs: Math.round(measuredColdStartupMs * 100) / 100,
      ttftMs,
      promptTokens,
      completionTokens,
      promptTokensPerSecond,
      tokensPerSecond,
      peakRssMb,
      checks: {
        frenchDrafting: frenchCheck,
        structuredToolCalling: toolCheck,
      },
      overallPassed,
    };
  } finally {
    const keepRunning =
      options.keepRunningAfterBenchmark ?? !startedByBench;
    if (!keepRunning && startedByBench) {
      await runtime.stop();
    }
  }
}
