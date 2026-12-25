import type { ChatCompletionTimings } from "./runtimeInterface.js";

/** The speeds llama.cpp measured, or an estimate from the whole duration when it gives none. */
export function extractTimings(
  rawResponse: unknown,
  totalDurationMs: number,
  usagePromptTokens?: number,
  usageCompletionTokens?: number,
): ChatCompletionTimings {
  const safeDurationMs = Math.max(1, totalDurationMs);
  const record =
    rawResponse && typeof rawResponse === "object"
      ? (rawResponse as Record<string, unknown>)
      : {};
  const timings =
    record.timings && typeof record.timings === "object"
      ? (record.timings as Record<string, unknown>)
      : null;

  const promptTokens =
    typeof timings?.prompt_n === "number"
      ? timings.prompt_n
      : (usagePromptTokens ?? 0);
  const completionTokens =
    typeof timings?.predicted_n === "number"
      ? timings.predicted_n
      : (usageCompletionTokens ?? 0);

  const promptMs =
    typeof timings?.prompt_ms === "number" && timings.prompt_ms > 0
      ? Math.round(timings.prompt_ms * 100) / 100
      : Math.round(Math.min(safeDurationMs * 0.25, safeDurationMs) * 100) / 100;
  const predictedMs =
    typeof timings?.predicted_ms === "number" && timings.predicted_ms > 0
      ? Math.round(timings.predicted_ms * 100) / 100
      : Math.round(Math.max(1, safeDurationMs - promptMs) * 100) / 100;

  const predictedPerTokenMs =
    typeof timings?.predicted_per_token_ms === "number" && timings.predicted_per_token_ms > 0
      ? timings.predicted_per_token_ms
      : completionTokens > 0
        ? predictedMs / completionTokens
        : 0;

  const promptTokensPerSecond =
    typeof timings?.prompt_per_second === "number" && timings.prompt_per_second > 0
      ? Math.round(timings.prompt_per_second * 100) / 100
      : promptTokens > 0 && promptMs > 0
        ? Math.round((promptTokens / (promptMs / 1000)) * 100) / 100
        : 0;

  const tokensPerSecond =
    typeof timings?.predicted_per_second === "number" && timings.predicted_per_second > 0
      ? Math.round(timings.predicted_per_second * 100) / 100
      : completionTokens > 0 && predictedMs > 0
        ? Math.round((completionTokens / (predictedMs / 1000)) * 100) / 100
        : 0;

  const ttftMs = Math.round((promptMs + predictedPerTokenMs) * 100) / 100;

  return {
    promptTokens,
    completionTokens,
    promptMs,
    predictedMs,
    promptTokensPerSecond,
    tokensPerSecond,
    ttftMs,
    totalDurationMs: Math.round(totalDurationMs * 100) / 100,
  };
}
