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
  SamplingDefaults,
} from "./types.js";

export const NANBEIGE_ADAPTER_ID = "nanbeige-4.3";
export const NANBEIGE_FAMILY = "nanbeige4.3-3b";

/** Compact 8 GB tier upper bounds for Nanbeige4.3-3B (Q4_K_M / Q6_K / Q8_0). */
export const NANBEIGE_MAX_CONTEXT_TOKENS = 16_384;
export const NANBEIGE_MAX_THREADS = 8;
export const NANBEIGE_COMPACT_BATCH_SIZE = 512;

export const NANBEIGE_SAMPLING_DEFAULTS: SamplingDefaults = {
  temperature: 0.6,
  topP: 0.95,
  topK: 40,
  minP: 0.05,
  repeatPenalty: 1.05,
};

const NANBEIGE_SPECIALTY_PROMPT: LocalizedSpecialtyPrompt = {
  en: [
    "You specialize in fast, reliable everyday drafting, email replies, concise document summaries, and structured local office edits on compact laptops.",
    "Keep answers direct and grounded in the user's files; when calling a tool, output only valid tool arguments without extraneous prose.",
  ].join(" "),
  fr: [
    "Tu excelles dans la rédaction rapide du quotidien, les réponses de courriels, les résumés concis de documents et les modifications bureautiques locales structurées sur ordinateurs compacts.",
    "Reste direct et fidèle aux fichiers de l'utilisateur ; lorsque tu appelles un outil, fournis uniquement des arguments JSON valides sans texte superflu.",
  ].join(" "),
};

/**
 * Creates the Cocoon {@link ModelAdapter} for `Nanbeige4.3-3B`
 * (Small / 8 GB tier: `Q4_K_M`, upgradeable to `Q6_K` / `Q8_0`).
 *
 * Configures compact memory flags (`--jinja`, `--cache-prompt`, `--cache-reuse 256`,
 * `--fit on`, `--offline`, bounded `-c` / `-t` / `-b`, and `-ngl 0` CPU fallback),
 * localized EN/FR prompts, `<think>` stripping, and dual OpenAI + embedded JSON tool parsing.
 */
export function createNanbeigeAdapter(): ModelAdapter {
  return {
    id: NANBEIGE_ADAPTER_ID,
    family: NANBEIGE_FAMILY,
    displayName: "Nanbeige4.3-3B",
    supportsToolCalling: true,
    supportsLazyPleSsd: false,
    supportsReasoningEffort: false,
    samplingDefaults: { ...NANBEIGE_SAMPLING_DEFAULTS },

    buildServerArgs(ctx: ModelLaunchContext): string[] {
      return buildCommonLlamaServerArgs(ctx, {
        maxContextTokens: NANBEIGE_MAX_CONTEXT_TOKENS,
        maxThreads: NANBEIGE_MAX_THREADS,
        batchSize: NANBEIGE_COMPACT_BATCH_SIZE,
        // The template writes the first mark itself. When the server adds it again, the second token is not the one of the publisher.
        overrideKv: "tokenizer.ggml.add_bos_token=bool:false",
      });
    },

    buildSystemPrompt(locale: LocaleCode, extraInstructions?: string): string {
      return buildCocoonSystemPrompt(locale, NANBEIGE_SPECIALTY_PROMPT, extraInstructions);
    },

    buildChatPayload(params: ChatPayloadParams): Record<string, unknown> {
      return buildOpenAiChatPayload(params, NANBEIGE_SAMPLING_DEFAULTS);
    },

    normalizeCompletionResponse(rawOpenAiResponse: unknown): NormalizedChatResponse {
      return normalizeOpenAiCompletionResponse(rawOpenAiResponse);
    },
  };
}

/**
 * Default Nanbeige4.3-3B adapter instance (`adapterId: "nanbeige-4.3"`).
 */
export const nanbeigeAdapter: ModelAdapter = createNanbeigeAdapter();
