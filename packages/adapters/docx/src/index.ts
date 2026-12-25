export {
  FileLockContentionError,
  PathGuard,
  PathPolicyError,
  RevisionNotFoundError,
  SafeDocxWriter,
  StaleEditError,
  acquireFileLock,
  computeSha256,
  listRevisions,
  restoreRevision,
  statFileSnapshot,
  type FileLockHandle,
  type FileLockOptions,
  type FileSnapshot,
  type SafeWriteOptions,
} from "./safeWriter.js";

export {
  compareDocx,
  createDocx,
  editDocx,
  readDocx,
  scanUnsupportedOoxmlParts,
  type CompareDocxOptions,
  type CompareDocxResult,
  type CreateDocxOptions,
  type CreateDocxResult,
  type DocxEditOperation,
  type DocxReadResult,
  type EditDocxOptions,
  type EditDocxResult,
} from "./docxEngine.js";

export type {
  CreateDocxSpec,
  DocxBlockInput,
  DocxListItemInput,
  DocxTextRunInput,
} from "./docxBlocks.js";

export {
  DOCX_MCP_TOOLS,
  handleMcpRequest,
  runCliAction,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type McpToolDefinition,
} from "./mcpServer.js";
