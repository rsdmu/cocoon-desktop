import type { LocaleCode, TaskStreamEvent, TaskStreamPhase } from "@cocoon/shared";
import type {
  ChatCompletionResult,
  ChatMessage,
  InferenceRuntime,
  ParsedToolCall,
  RawOpenAiToolCall,
  ReasoningEffort,
  ToolChoice,
  ToolDefinition,
} from "./runtimeInterface.js";

export const DEFAULT_AGENT_MAX_TURNS = 4;
export const HARD_AGENT_MAX_TURNS = 6;

export interface AgentToolResultOutcome {
  kind: "tool_result";
  output: unknown;
  summary?: string;
}

export interface AgentPreviewProposalOutcome {
  kind: "preview_proposal";
  toolName: string;
  arguments: Record<string, unknown>;
  summary: string;
}

export interface AgentApprovalRequiredOutcome {
  kind: "approval_required";
  toolName: string;
  arguments: Record<string, unknown>;
  reason: string;
}

export type AgentToolExecutionOutcome =
  | AgentToolResultOutcome
  | AgentPreviewProposalOutcome
  | AgentApprovalRequiredOutcome;

export interface ProposedToolAction {
  toolCallId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  summary: string;
  turnIndex: number;
}

export interface AgentApprovalRequiredAction {
  toolCallId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  reason: string;
  turnIndex: number;
}

export interface AgentToolTranscriptEntry {
  turnIndex: number;
  toolCall: ParsedToolCall;
  outcome: AgentToolExecutionOutcome;
}

export interface LocalAgentToolLoopOptions {
  runtime: InferenceRuntime;
  requestId: string;
  locale: LocaleCode;
  systemPrompt: string;
  userPrompt: string;
  tools: ToolDefinition[];
  executeTool: (toolCall: ParsedToolCall) => Promise<AgentToolExecutionOutcome>;
  /** Maximum model inference turns (defaults to 4, hard-capped at 6). */
  maxTurns?: number;
  maxTokens?: number;
  temperature?: number;
  seed?: number;
  toolChoice?: ToolChoice;
  reasoningEffort?: ReasoningEffort;
  chatTemplateKwargs?: Record<string, unknown>;
  timeoutMs?: number;
  signal?: AbortSignal;
  onEvent?: (event: TaskStreamEvent) => void;
}

export type LocalAgentLoopStatus =
  | "completed"
  | "preview_ready"
  | "approval_required"
  | "cancelled"
  | "max_turns_reached";

export interface LocalAgentToolLoopResult {
  requestId: string;
  status: LocalAgentLoopStatus;
  content: string;
  reasoningContent?: string;
  proposedToolAction?: ProposedToolAction;
  approvalRequired?: AgentApprovalRequiredAction;
  toolTranscript: AgentToolTranscriptEntry[];
  messages: ChatMessage[];
  turns: ChatCompletionResult[];
  turnsExecuted: number;
  durationMs: number;
}

function clampMaxTurns(requested?: number): number {
  if (typeof requested !== "number" || !Number.isFinite(requested)) {
    return DEFAULT_AGENT_MAX_TURNS;
  }
  return Math.max(1, Math.min(HARD_AGENT_MAX_TURNS, Math.floor(requested)));
}

function serializeToolOutput(output: unknown): string {
  if (typeof output === "string") return output;
  try {
    return JSON.stringify(output ?? {});
  } catch {
    return String(output);
  }
}

function toRawOpenAiToolCalls(toolCalls: ParsedToolCall[]): RawOpenAiToolCall[] {
  return toolCalls.map((call) => ({
    id: call.id,
    type: "function",
    function: { name: call.name, arguments: call.rawArguments || JSON.stringify(call.arguments) },
  }));
}

function localizedCopy(locale: LocaleCode) {
  const fr = locale === "fr";
  return {
    starting: fr ? "Démarrage de l'assistant local…" : "Starting local assistant…",
    thinking: fr ? "Analyse de votre demande…" : "Thinking…",
    runningTool: (name: string) => (fr ? `Exécution de l'outil ${name}…` : `Running tool ${name}…`),
    toolDone: (name: string) => (fr ? `Résultat reçu de ${name}.` : `Received result from ${name}.`),
    previewReady: fr ? "Aperçu prêt avant enregistrement." : "Preview ready before saving.",
    approvalNeeded: fr
      ? "Action externe en attente de votre approbation explicite."
      : "External action paused for explicit user approval.",
    finalizing: fr ? "Finalisation de la réponse…" : "Finalizing response…",
    done: fr ? "Terminé." : "Done.",
    maxTurns: fr ? "Nombre maximal d'étapes locales atteint." : "Maximum local agent turns reached.",
    cancelled: fr ? "Tâche annulée par l'utilisateur." : "Task cancelled by user.",
  };
}

/**
 * Runs a bounded multi-turn local agentic tool loop over Cocoon's live SSE streaming runtime.
 *
 * Enforces Cocoon's 3-tier safety contract:
 * 1. `tool_result`: read-only tools append OpenAI `role: "tool"` messages and continue.
 * 2. `preview_proposal`: local writes never touch disk in-loop; returned for Preview -> Save/Apply.
 * 3. `approval_required`: external actions halt immediately for explicit ApprovalDialog review.
 */
export async function runLocalAgentToolLoop(
  options: LocalAgentToolLoopOptions,
): Promise<LocalAgentToolLoopResult> {
  const startedAt = Date.now();
  const maxTurns = clampMaxTurns(options.maxTurns);
  const copy = localizedCopy(options.locale);

  const emit = (
    phase: TaskStreamPhase,
    details: Omit<TaskStreamEvent, "requestId" | "phase" | "timestamp"> = {},
  ): void => {
    options.onEvent?.({
      requestId: options.requestId,
      phase,
      ...details,
      timestamp: new Date().toISOString(),
    });
  };

  const messages: ChatMessage[] = [];
  if (options.systemPrompt.trim().length > 0) {
    messages.push({ role: "system", content: options.systemPrompt });
  }
  messages.push({ role: "user", content: options.userPrompt });

  const turns: ChatCompletionResult[] = [];
  const toolTranscript: AgentToolTranscriptEntry[] = [];
  const reasoningParts: string[] = [];
  let latestContent = "";

  const buildResult = (
    status: LocalAgentLoopStatus,
    extra: Partial<Pick<LocalAgentToolLoopResult, "proposedToolAction" | "approvalRequired">> = {},
    contentOverride?: string,
  ): LocalAgentToolLoopResult => {
    const combinedReasoning = reasoningParts.join("\n\n").trim();
    return {
      requestId: options.requestId,
      status,
      content: contentOverride ?? latestContent,
      ...(combinedReasoning ? { reasoningContent: combinedReasoning } : {}),
      ...extra,
      toolTranscript,
      messages,
      turns,
      turnsExecuted: turns.length,
      durationMs: Math.max(0, Date.now() - startedAt),
    };
  };

  const finalizeAndReturn = (
    turnIndex: number,
    status: LocalAgentLoopStatus,
    finalizingMsg: string,
    doneMsg: string,
    eventMeta: { toolName?: string; toolSummary?: string } = {},
    extra: Partial<Pick<LocalAgentToolLoopResult, "proposedToolAction" | "approvalRequired">> = {},
  ): LocalAgentToolLoopResult => {
    const text = latestContent || undefined;
    emit("finalizing", { turnIndex, ...eventMeta, accumulatedText: text, message: finalizingMsg });
    emit("done", { turnIndex, ...eventMeta, accumulatedText: text, message: doneMsg });
    return buildResult(status, extra);
  };

  const cancelAndReturn = (turnIndex: number, partial?: string): LocalAgentToolLoopResult => {
    const finalContent = latestContent || partial || "";
    emit("error", { turnIndex, accumulatedText: finalContent || undefined, message: copy.cancelled });
    return buildResult("cancelled", {}, finalContent);
  };

  if (options.signal?.aborted) {
    return cancelAndReturn(0);
  }
  emit("starting", { turnIndex: 0, message: copy.starting });

  for (let turnIndex = 0; turnIndex < maxTurns; turnIndex += 1) {
    if (options.signal?.aborted) {
      return cancelAndReturn(turnIndex);
    }

    emit("thinking", { turnIndex, message: copy.thinking });
    let partialTurnContent = "";

    let completion: ChatCompletionResult;
    try {
      completion = await options.runtime.streamChatCompletion({
        messages,
        locale: options.locale,
        tools: options.tools.length > 0 ? options.tools : undefined,
        toolChoice: options.tools.length > 0 ? (options.toolChoice ?? "auto") : undefined,
        maxTokens: options.maxTokens,
        temperature: options.temperature,
        seed: options.seed,
        reasoningEffort: options.reasoningEffort,
        chatTemplateKwargs: options.chatTemplateKwargs,
        timeoutMs: options.timeoutMs,
        stream: true,
        signal: options.signal,
        onReasoningToken: (delta, accumulated) => {
          if (!options.signal?.aborted) {
            emit("thinking", { turnIndex, tokenDelta: delta, accumulatedText: accumulated });
          }
        },
        onToken: (delta, accumulated) => {
          if (!options.signal?.aborted) {
            partialTurnContent = accumulated;
            emit("streaming", { turnIndex, tokenDelta: delta, accumulatedText: accumulated });
          }
        },
      });
    } catch (error) {
      if (options.signal?.aborted) {
        return cancelAndReturn(turnIndex, partialTurnContent);
      }
      emit("error", { turnIndex, message: error instanceof Error ? error.message : String(error) });
      throw error;
    }

    if (options.signal?.aborted) {
      return cancelAndReturn(turnIndex, completion.content || partialTurnContent);
    }

    turns.push(completion);
    if (completion.content.trim().length > 0) {
      latestContent = completion.content.trim();
    }
    if (completion.reasoningContent?.trim()) {
      reasoningParts.push(completion.reasoningContent.trim());
    }

    const rawToolCalls =
      completion.toolCalls.length > 0 ? toRawOpenAiToolCalls(completion.toolCalls) : undefined;
    messages.push({
      role: "assistant",
      content: completion.content,
      ...(rawToolCalls ? { tool_calls: rawToolCalls } : {}),
    });

    if (completion.toolCalls.length === 0) {
      return finalizeAndReturn(turnIndex, "completed", copy.finalizing, copy.done);
    }

    for (const toolCall of completion.toolCalls) {
      if (options.signal?.aborted) {
        return cancelAndReturn(turnIndex);
      }
      emit("tool_call", { turnIndex, toolName: toolCall.name, message: copy.runningTool(toolCall.name) });

      let outcome: AgentToolExecutionOutcome;
      try {
        outcome = await options.executeTool(toolCall);
      } catch (error) {
        if (options.signal?.aborted) {
          return cancelAndReturn(turnIndex);
        }
        emit("error", {
          turnIndex,
          toolName: toolCall.name,
          message: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }

      toolTranscript.push({ turnIndex, toolCall, outcome });
      if (options.signal?.aborted) {
        return cancelAndReturn(turnIndex);
      }

      if (outcome.kind === "approval_required") {
        const approvalRequired: AgentApprovalRequiredAction = {
          toolCallId: toolCall.id,
          toolName: outcome.toolName,
          arguments: outcome.arguments,
          reason: outcome.reason,
          turnIndex,
        };
        return finalizeAndReturn(
          turnIndex,
          "approval_required",
          copy.approvalNeeded,
          copy.approvalNeeded,
          { toolName: outcome.toolName, toolSummary: outcome.reason },
          { approvalRequired },
        );
      }

      if (outcome.kind === "preview_proposal") {
        const proposedToolAction: ProposedToolAction = {
          toolCallId: toolCall.id,
          toolName: outcome.toolName,
          arguments: outcome.arguments,
          summary: outcome.summary,
          turnIndex,
        };
        emit("tool_result", {
          turnIndex,
          toolName: outcome.toolName,
          toolSummary: outcome.summary,
          message: outcome.summary,
        });
        return finalizeAndReturn(
          turnIndex,
          "preview_ready",
          copy.previewReady,
          copy.previewReady,
          { toolName: outcome.toolName, toolSummary: outcome.summary },
          { proposedToolAction },
        );
      }

      const summary = outcome.summary ?? copy.toolDone(toolCall.name);
      emit("tool_result", { turnIndex, toolName: toolCall.name, toolSummary: summary, message: summary });
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        name: toolCall.name,
        content: serializeToolOutput(outcome.output),
      });
    }
  }

  return finalizeAndReturn(maxTurns - 1, "max_turns_reached", copy.maxTurns, copy.maxTurns);
}
