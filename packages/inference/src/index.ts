export {
  MIN_CONTEXT_TOKENS,
  SingleModelGuard,
  SingleModelInvariantError,
  computeBoundedThreads,
  computeRamSafeContextCap,
} from "./runtimeGuard.js";

export type {
  BenchmarkCompatibilityCheck,
  BenchmarkReport,
  ChatCompletionRequest,
  ChatCompletionResult,
  ChatCompletionTimings,
  ChatMessage,
  ChatMessageRole,
  InferenceRuntime,
  ParsedToolCall,
  RawOpenAiToolCall,
  ReasoningEffort,
  RuntimeExecutionMode,
  RuntimeHealth,
  RuntimeStartOptions,
  RuntimeStatus,
  TokenUsage,
  ToolChoice,
  ToolDefinition,
} from "./runtimeInterface.js";

export { getWorkspaceCandidateRoots } from "./localPaths.js";

export {
  LLAMA_CPP_RELEASE,
  SUPPORTED_RUNTIME_PLATFORMS,
  findFileRecursively,
  getLlamaServerBinaryName,
  resolveLlamaServerBinary,
  resolveLlamaServerBinaryPath,
  type BinaryResolutionSource,
  type ResolveLlamaServerOptions,
  type ResolvedLlamaServerBinary,
} from "./serverBinary.js";

export {
  resolveManifestPath,
  tryLoadModelManifest,
  type ResolveManifestOptions,
} from "./modelManifest.js";

export {
  resolveRuntimeModel,
  type ModelResolutionSource,
  type ResolveRuntimeModelOptions,
  type ResolvedModelSelection,
} from "./runtimeResolver.js";

export { postLoopbackJson, type LoopbackHttpResponse } from "./loopbackHttp.js";

export {
  postLoopbackSseChatCompletion,
  type LoopbackSseOptions,
  type ReconstructedOpenAiToolCall,
  type ReconstructedSseChatCompletion,
} from "./loopbackSse.js";

export {
  MemoryPreflightError,
  buildLlamaServerLaunchPlan,
  type LlamaServerLaunchPlan,
} from "./launchPlan.js";

export { buildLlamaServerSpawnEnv, findEphemeralLoopbackPort, readProcessRssMb, terminateProcess } from "./serverProcess.js";

export { endLeftServer, strikeOut, writeDown } from "./leftServer.js";

export {
  LLAMA_SERVER_ENGINE_NAME,
  LLAMA_SERVER_ENGINE_VERSION,
  LlamaServerRuntime,
  type LlamaServerRuntimeOptions,
} from "./llamaServerRuntime.js";

export {
  BENCHMARK_OFFICE_TOOLS,
  runRuntimeBenchmark,
  type BenchmarkRunOptions,
} from "./benchmarkRunner.js";
