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

export const INKLING_ADAPTER_ID = "inkling-2-mini";
export const INKLING_FAMILY = "inkling-2-mini";

/** Bounded 16 GB tier ceilings for Inkling-2-Mini GSQ-RCO (26.4B looped MoE). */
export const INKLING_MAX_CONTEXT_TOKENS = 32_768;
export const INKLING_MAX_THREADS = 12;

export const INKLING_SAMPLING_DEFAULTS: SamplingDefaults = {
  temperature: 0.6,
  topP: 0.95,
  topK: 40,
  minP: 0.05,
  repeatPenalty: 1.05,
};

const INKLING_SPECIALTY_PROMPT: LocalizedSpecialtyPrompt = {
  en: [
    "You handle multi-document analysis, detailed Word reports, Excel spreadsheet reconciliation, and structured PowerPoint decks on 16 GB workstations.",
    "Verify figures against local sources before editing files, keep internal reasoning separate from your final answer, and cite file names and sections clearly.",
  ].join(" "),
  fr: [
    "Tu prends en charge l'analyse multi-documents, les rapports Word détaillés, la vérification de chiffriers Excel et la préparation de présentations PowerPoint structurées sur postes 16 Go.",
    "Vérifie les chiffres d'après les sources locales avant toute modification, garde ton raisonnement interne séparé de la réponse finale et cite clairement les noms de fichiers et emplacements.",
  ].join(" "),
};

/**
 * Said with each request: left out, the template asks for « high », and the person waits a minute or
 * more for the first word. The template has no « off »: its lowest effort is « none », and it may still think.
 */
const effortOf = ({ reasoningEffort = "low" }: ChatPayloadParams): ReasoningEffort | "none" => (reasoningEffort === "off" ? "none" : reasoningEffort);

/**
 * Creates the Cocoon {@link ModelAdapter} for `Inkling-2-Mini GSQ-RCO`
 * (Medium / 16 GB tier: `Q2_K_XL`, upgradeable to `IQ3_XXS` / `IQ3_S` / `UD-Q4_K_M`,
 * 26.4B looped MoE with optional `dspark-Inkling-2-Mini` speculative draft decoding).
 *
 * Wires `--jinja`, `--cache-prompt`, `--cache-reuse 256`, `--fit on`, `--offline`,
 * `--reasoning-format deepseek`, optional `--model-draft <draftModelPath>`, and
 * strict CPU fallback (`-ngl 0`).
 */
export function createInklingAdapter(): ModelAdapter {
  return {
    id: INKLING_ADAPTER_ID,
    family: INKLING_FAMILY,
    displayName: "Inkling-2-Mini GSQ-RCO",
    supportsToolCalling: true,
    supportsLazyPleSsd: false,
    supportsReasoningEffort: true,
    samplingDefaults: { ...INKLING_SAMPLING_DEFAULTS },

    buildServerArgs(ctx: ModelLaunchContext): string[] {
      return buildCommonLlamaServerArgs(ctx, {
        maxContextTokens: INKLING_MAX_CONTEXT_TOKENS,
        maxThreads: INKLING_MAX_THREADS,
        draftModelPath: ctx.draftModelPath,
        reasoningFormat: "deepseek",
      });
    },

    buildSystemPrompt(locale: LocaleCode, extraInstructions?: string): string {
      return buildCocoonSystemPrompt(locale, INKLING_SPECIALTY_PROMPT, extraInstructions);
    },

    buildChatPayload(params: ChatPayloadParams): Record<string, unknown> {
      return buildOpenAiChatPayload(params, INKLING_SAMPLING_DEFAULTS, { reasoningEffort: effortOf(params) });
    },

    normalizeCompletionResponse(rawOpenAiResponse: unknown): NormalizedChatResponse {
      return normalizeOpenAiCompletionResponse(rawOpenAiResponse);
    },
  };
}

/**
 * Default Inkling-2-Mini GSQ-RCO adapter instance (`adapterId: "inkling-2-mini"`).
 */
export const inklingAdapter: ModelAdapter = createInklingAdapter();
