import type {
  NormalizedChatResponse,
  ParsedToolCall,
  RawOpenAiToolCall,
  TokenUsage,
} from "./types.js";

const TOOL_NAME_RE = /^[a-zA-Z_][a-zA-Z0-9_.:/-]{0,127}$/;
const CLOSED_THINK_RE = /<(think|thought)>([\s\S]*?)<\/\1>/gi;
const OPEN_THINK_RE = /<(think|thought)>([\s\S]*)$/i;
const ORPHAN_CLOSE_THINK_RE = /^([\s\S]*?)<\/(?:think|thought)>/i;
const XML_TOOL_CALL_RE = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
const FENCED_JSON_RE = /```(?:json|tool_call|tool)?\s*\n?([\s\S]*?)```/gi;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Separates inline `<think>...</think>` / `<thought>...</thought>` segments
 * (including orphaned closing tags or unclosed truncated tags) from final content.
 */
export function extractReasoningBlocks(rawText: string): { content: string; reasoning: string } {
  const parts: string[] = [];
  let working = rawText.replace(/\r\n/g, "\n");

  working = working.replace(CLOSED_THINK_RE, (_match, _tag: string, inner: string) => {
    const trimmed = inner.trim();
    if (trimmed) {
      parts.push(trimmed);
    }
    return "";
  });

  const orphanClose = working.match(ORPHAN_CLOSE_THINK_RE);
  if (orphanClose) {
    const leadingThought = orphanClose[1].trim();
    if (leadingThought) {
      parts.push(leadingThought);
    }
    working = working.slice(orphanClose[0].length);
  }

  const unclosedOpen = working.match(OPEN_THINK_RE);
  if (unclosedOpen) {
    const trailingThought = unclosedOpen[2].trim();
    if (trailingThought) {
      parts.push(trailingThought);
    }
    working = working.slice(0, unclosedOpen.index ?? working.length);
  }

  return {
    content: working.trim(),
    reasoning: parts.join("\n\n").trim(),
  };
}

function parseArgumentsValue(raw: unknown): { parsed: Record<string, unknown>; rawJson: string } {
  if (isPlainRecord(raw)) {
    return { parsed: { ...raw }, rawJson: JSON.stringify(raw) };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { parsed: {}, rawJson: "{}" };
    }
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isPlainRecord(parsed)) {
        return { parsed, rawJson: trimmed };
      }
      return { parsed: { value: parsed }, rawJson: trimmed };
    } catch {
      return { parsed: { _raw: trimmed }, rawJson: trimmed };
    }
  }
  return { parsed: {}, rawJson: "{}" };
}

function normalizeSingleToolCallObject(
  candidate: unknown,
  fallbackIndex: number,
  source: "openai" | "embedded_json",
): ParsedToolCall | null {
  if (!isPlainRecord(candidate)) {
    return null;
  }

  if (isPlainRecord(candidate.tool_call)) {
    return normalizeSingleToolCallObject(candidate.tool_call, fallbackIndex, source);
  }

  const fnObj = isPlainRecord(candidate.function) ? candidate.function : null;
  const rawName = fnObj ? fnObj.name : candidate.name;
  if (typeof rawName !== "string") {
    return null;
  }
  const name = rawName.trim();
  if (!TOOL_NAME_RE.test(name)) {
    return null;
  }

  const hasArguments = fnObj
    ? "arguments" in fnObj || "parameters" in fnObj
    : "arguments" in candidate || "parameters" in candidate;
  if (source === "embedded_json" && !hasArguments) {
    return null;
  }

  const rawArgsValue = fnObj
    ? (fnObj.arguments ?? fnObj.parameters)
    : (candidate.arguments ?? candidate.parameters);

  if (
    source === "embedded_json" &&
    !isPlainRecord(rawArgsValue) &&
    typeof rawArgsValue !== "string"
  ) {
    return null;
  }

  const { parsed, rawJson } = parseArgumentsValue(rawArgsValue);
  const id =
    typeof candidate.id === "string" && candidate.id.trim().length > 0
      ? candidate.id.trim()
      : `call_${fallbackIndex}`;

  return { id, name, arguments: parsed, rawArguments: rawJson, source };
}

function parseJsonPayloadAsToolCalls(
  jsonText: string,
  nextIndex: () => number,
): ParsedToolCall[] {
  const trimmed = jsonText.trim();
  if (!trimmed || (!trimmed.startsWith("{") && !trimmed.startsWith("["))) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [];
  }

  const items: unknown[] = Array.isArray(parsed)
    ? parsed
    : isPlainRecord(parsed) && Array.isArray(parsed.tool_calls)
      ? parsed.tool_calls
      : [parsed];

  const results: ParsedToolCall[] = [];
  for (const item of items) {
    const call = normalizeSingleToolCallObject(item, nextIndex(), "embedded_json");
    if (call) {
      results.push(call);
    }
  }
  return results;
}

function findTopLevelJsonSpans(text: string): Array<{ start: number; end: number; raw: string }> {
  const spans: Array<{ start: number; end: number; raw: string }> = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === "{") {
      if (depth === 0) {
        start = i;
      }
      depth += 1;
    } else if (ch === "}" && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        spans.push({ start, end: i + 1, raw: text.slice(start, i + 1) });
        start = -1;
      }
    }
  }
  return spans;
}

/**
 * Extracts fallback tool calls embedded in `<tool_call>` XML tags, fenced JSON blocks,
 * or standalone JSON objects, removing extracted tool payloads from user-facing text.
 */
export function extractEmbeddedToolCalls(
  content: string,
  startIndex = 1,
): { content: string; toolCalls: ParsedToolCall[] } {
  const toolCalls: ParsedToolCall[] = [];
  let counter = startIndex;
  const nextIndex = () => {
    const current = counter;
    counter += 1;
    return current;
  };

  let working = content.replace(XML_TOOL_CALL_RE, (fullMatch, inner: string) => {
    const found = parseJsonPayloadAsToolCalls(inner, nextIndex);
    if (found.length > 0) {
      toolCalls.push(...found);
      return "";
    }
    return fullMatch;
  });

  working = working.replace(FENCED_JSON_RE, (fullMatch, inner: string) => {
    const found = parseJsonPayloadAsToolCalls(inner, nextIndex);
    if (found.length > 0) {
      toolCalls.push(...found);
      return "";
    }
    return fullMatch;
  });

  const trimmedWorking = working.trim();
  if (trimmedWorking.startsWith("[") && trimmedWorking.endsWith("]")) {
    const arrayCalls = parseJsonPayloadAsToolCalls(trimmedWorking, nextIndex);
    if (arrayCalls.length > 0) {
      toolCalls.push(...arrayCalls);
      working = "";
    }
  }

  const spans = findTopLevelJsonSpans(working);
  if (spans.length > 0) {
    const segments: string[] = [];
    let cursor = 0;
    for (const span of spans) {
      const found = parseJsonPayloadAsToolCalls(span.raw, nextIndex);
      if (found.length > 0) {
        segments.push(working.slice(cursor, span.start));
        toolCalls.push(...found);
        cursor = span.end;
      }
    }
    if (cursor > 0) {
      segments.push(working.slice(cursor));
      working = segments.join("");
    }
  }

  return {
    content: working.replace(/\n{3,}/g, "\n\n").trim(),
    toolCalls,
  };
}

function extractMessageText(rawContent: unknown): string {
  if (typeof rawContent === "string") {
    return rawContent;
  }
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }
        if (isPlainRecord(part) && typeof part.text === "string") {
          return part.text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function extractUsage(rawResponse: Record<string, unknown>): TokenUsage | undefined {
  if (!isPlainRecord(rawResponse.usage)) {
    return undefined;
  }
  const usage = rawResponse.usage;
  const promptTokens = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0;
  const completionTokens =
    typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0;
  const totalTokens =
    typeof usage.total_tokens === "number" ? usage.total_tokens : promptTokens + completionTokens;

  let reasoningTokens: number | undefined;
  if (
    isPlainRecord(usage.completion_tokens_details) &&
    typeof usage.completion_tokens_details.reasoning_tokens === "number"
  ) {
    reasoningTokens = usage.completion_tokens_details.reasoning_tokens;
  } else if (typeof usage.reasoning_tokens === "number") {
    reasoningTokens = usage.reasoning_tokens;
  }

  return reasoningTokens !== undefined
    ? { promptTokens, completionTokens, totalTokens, reasoningTokens }
    : { promptTokens, completionTokens, totalTokens };
}

function dedupeToolCalls(calls: ParsedToolCall[]): ParsedToolCall[] {
  const seen = new Set<string>();
  const unique: ParsedToolCall[] = [];
  for (const call of calls) {
    const key = `${call.name}::${JSON.stringify(call.arguments)}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(call);
    }
  }
  return unique;
}

/**
 * Normalizes a raw OpenAI-compatible `/v1/chat/completions` JSON response into
 * clean content, separated `reasoningContent`, parsed `toolCalls`, `finishReason`, and `usage`.
 */
export function normalizeOpenAiCompletionResponse(
  rawOpenAiResponse: unknown,
): NormalizedChatResponse {
  if (!isPlainRecord(rawOpenAiResponse)) {
    return { content: "", toolCalls: [], finishReason: "stop" };
  }

  const choices = Array.isArray(rawOpenAiResponse.choices) ? rawOpenAiResponse.choices : [];
  const firstChoice = isPlainRecord(choices[0]) ? choices[0] : {};
  const message = isPlainRecord(firstChoice.message) ? firstChoice.message : {};

  const nativeReasoning =
    typeof message.reasoning_content === "string"
      ? message.reasoning_content.trim()
      : typeof message.reasoning === "string"
        ? message.reasoning.trim()
        : "";

  const rawText = extractMessageText(message.content);
  const { content: textWithoutThinking, reasoning: inlineReasoning } =
    extractReasoningBlocks(rawText);

  const reasoningParts: string[] = [];
  if (nativeReasoning) {
    reasoningParts.push(nativeReasoning);
  }
  if (inlineReasoning && inlineReasoning !== nativeReasoning) {
    reasoningParts.push(inlineReasoning);
  }
  const combinedReasoning = reasoningParts.join("\n\n").trim();

  const nativeToolCalls: ParsedToolCall[] = [];
  if (Array.isArray(message.tool_calls)) {
    for (let idx = 0; idx < message.tool_calls.length; idx += 1) {
      const parsed = normalizeSingleToolCallObject(
        message.tool_calls[idx] as RawOpenAiToolCall,
        idx + 1,
        "openai",
      );
      if (parsed) {
        nativeToolCalls.push(parsed);
      }
    }
  }

  const { content: cleanContent, toolCalls: embeddedCalls } = extractEmbeddedToolCalls(
    textWithoutThinking,
    nativeToolCalls.length + 1,
  );

  const toolCalls = dedupeToolCalls([...nativeToolCalls, ...embeddedCalls]);

  const rawFinishReason =
    typeof firstChoice.finish_reason === "string" && firstChoice.finish_reason.trim().length > 0
      ? firstChoice.finish_reason.trim()
      : "stop";
  const finishReason =
    rawFinishReason === "stop" && toolCalls.length > 0 ? "tool_calls" : rawFinishReason;

  const usage = extractUsage(rawOpenAiResponse);

  const normalized: NormalizedChatResponse = {
    content: cleanContent,
    toolCalls,
    finishReason,
  };

  if (combinedReasoning) {
    normalized.reasoningContent = combinedReasoning;
  }
  if (usage) {
    normalized.usage = usage;
  }

  return normalized;
}
