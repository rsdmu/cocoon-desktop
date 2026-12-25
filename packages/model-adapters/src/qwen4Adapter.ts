import { normalizeOpenAiCompletionResponse } from "./completionResponse.js";
import {
  buildCocoonSystemPrompt,
  buildCommonLlamaServerArgs,
  buildOpenAiChatPayload,
  type LocalizedSpecialtyPrompt,
} from "./genericAdapter.js";
import type {
  ChatPayloadParams,
  LocaleCode,
  ModelAdapter,
  ModelLaunchContext,
  NormalizedChatResponse,
  ReasoningEffort,
  SamplingDefaults,
} from "./types.js";

export const QWEN4_ADAPTER_ID = "qwen4-35b-a3b";
export const QWEN4_FAMILY = "qwen4-35b-a3b";

/** Bounded 24 GB+ tier ceilings for Qwen4-35B-A3B GSQ-RCO (hybrid MoE + 20B n-gram PLE). */
export const QWEN4_MAX_CONTEXT_TOKENS = 65_536;
export const QWEN4_MAX_THREADS = 16;

export const QWEN4_VALID_REASONING_EFFORTS: readonly ReasoningEffort[] = [
  "off",
  "low",
  "high",
  "xhigh",
] as const;

export const QWEN4_SAMPLING_DEFAULTS: SamplingDefaults = {
  temperature: 0.6,
  topP: 0.95,
  topK: 20,
  minP: 0.02,
  repeatPenalty: 1.02,
};

const QWEN4_SPECIALTY_PROMPT: LocalizedSpecialtyPrompt = {
  en: [
    "You handle complex multi-file synthesis, cross-document legal and financial comparisons, intricate Excel workbooks, and executive Word or PowerPoint deliverables.",
    "Maintain disciplined citations to exact local source files and locations, keep internal chain-of-thought out of user-facing prose, and call tools with crisp, schema-valid JSON.",
  ].join(" "),
  fr: [
    "Tu prends en charge la synthèse complexe multi-fichiers, la comparaison croisée de documents juridiques et financiers, les classeurs Excel élaborés et les livrables Word ou PowerPoint de direction.",
    "Maintiens des citations rigoureuses vers les fichiers et emplacements locaux exacts, garde le raisonnement interne hors du texte final et appelle les outils avec un JSON strictement conforme au schéma.",
  ].join(" "),
};

function assertValidReasoningEffort(effort: ReasoningEffort): ReasoningEffort {
  if (!QWEN4_VALID_REASONING_EFFORTS.includes(effort)) {
    throw new RangeError(
      `Unsupported Qwen4 reasoning_effort "${String(effort)}". ` +
        `Expected one of: ${QWEN4_VALID_REASONING_EFFORTS.join(", ")}.`,
    );
  }
  return effort;
}

/**
 * Selects the Qwen4 `reasoning_effort` for a chat completion turn:
 * - Honors any explicit `params.reasoningEffort` (`off` | `low` | `high` | `xhigh`).
 * - Defaults to `"off"` when structured tool calls are expected (`structuredToolCall`
 *   or declared `tools` with `toolChoice !== "none"`) for fast, low-latency tool invocations.
 * - Defaults to `"low"` for crisp everyday reasoning latency otherwise.
 */
export function resolveQwen4ReasoningEffort(params: ChatPayloadParams): ReasoningEffort {
  if (params.reasoningEffort !== undefined) {
    return assertValidReasoningEffort(params.reasoningEffort);
  }
  const expectsStructuredToolCall =
    params.structuredToolCall === true ||
    (Array.isArray(params.tools) && params.tools.length > 0 && params.toolChoice !== "none");
  return expectsStructuredToolCall ? "off" : "low";
}

/**
 * Creates the Cocoon {@link ModelAdapter} for `Qwen4-35B-A3B GSQ-RCO`
 * (Large / 24 GB+ tier: `IQ3_XXS`, upgradeable to `IQ3_S` / `UD-IQ4_XS` / `UD-Q4_K_M`,
 * 35B-A3B hybrid attention MoE + 20B n-gram PLE table).
 *
 * Explicitly wires `--ple <pleShardPath>` and `--lazy-mode on` while keeping `mmap`
 * enabled (NEVER emitting `--no-mmap`) so the 21.76 GB / 40.96 GB PLE table streams
 * lazily from SSD with zero VRAM cost. Also configures `--jinja`, `--cache-prompt`,
 * `--cache-reuse 256`, `--fit on`, `--offline`, `--reasoning-format deepseek`,
 * per-request `reasoning_effort`, and CPU fallback (`-ngl 0`).
 */
export function createQwen4Adapter(): ModelAdapter {
  return {
    id: QWEN4_ADAPTER_ID,
    family: QWEN4_FAMILY,
    displayName: "Qwen4-35B-A3B GSQ-RCO",
    supportsToolCalling: true,
    supportsLazyPleSsd: true,
    supportsReasoningEffort: true,
    samplingDefaults: { ...QWEN4_SAMPLING_DEFAULTS },

    buildServerArgs(ctx: ModelLaunchContext): string[] {
      const serverReasoningEffort =
        ctx.reasoningEffort !== undefined
          ? assertValidReasoningEffort(ctx.reasoningEffort)
          : "low";

      return buildCommonLlamaServerArgs(ctx, {
        maxContextTokens: QWEN4_MAX_CONTEXT_TOKENS,
        maxThreads: QWEN4_MAX_THREADS,
        pleShardPath: ctx.pleShardPath,
        lazyMode: ctx.useLazyPleSsd ? "on" : "off",
        draftModelPath: ctx.draftModelPath,
        reasoningFormat: "deepseek",
        reasoningEffortFlag: serverReasoningEffort,
      });
    },

    buildSystemPrompt(locale: LocaleCode, extraInstructions?: string): string {
      return buildCocoonSystemPrompt(locale, QWEN4_SPECIALTY_PROMPT, extraInstructions);
    },

    buildChatPayload(params: ChatPayloadParams): Record<string, unknown> {
      const reasoningEffort = resolveQwen4ReasoningEffort(params);
      return buildOpenAiChatPayload(params, QWEN4_SAMPLING_DEFAULTS, {
        reasoningEffort,
      });
    },

    normalizeCompletionResponse(rawOpenAiResponse: unknown): NormalizedChatResponse {
      return normalizeOpenAiCompletionResponse(rawOpenAiResponse);
    },
  };
}

/**
 * Default Qwen4-35B-A3B GSQ-RCO adapter instance (`adapterId: "qwen4-35b-a3b"`).
 */
export const qwen4Adapter: ModelAdapter = createQwen4Adapter();
