#!/usr/bin/env node
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import * as readline from "node:readline";
import { pathToFileURL } from "node:url";
import type { CreateDocxSpec } from "./docxBlocks.js";
import {
  compareDocx,
  createDocx,
  editDocx,
  readDocx,
  type CompareDocxOptions,
  type CreateDocxOptions,
  type DocxEditOperation,
  type EditDocxOptions,
} from "./docxEngine.js";
import { PathGuard, listRevisions, restoreRevision } from "./safeWriter.js";

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export const DOCX_MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: "word_read",
    description:
      "Read structured paragraphs, headings, lists, tables, metadata, tracked changes, and unsupported OOXML warnings from a DOCX file.",
    inputSchema: {
      type: "object",
      required: ["path"],
      properties: {
        path: { type: "string", description: "Absolute path to an approved .docx file." },
      },
    },
  },
  {
    name: "word_create",
    description:
      "Create an editable DOCX letter or report with headings, formatted paragraphs, lists, tables, embedded PNG/JPEG images, and optional DOCX template.",
    inputSchema: {
      type: "object",
      required: ["targetPath", "spec"],
      properties: {
        targetPath: { type: "string", description: "Destination .docx path inside an approved folder." },
        spec: {
          type: "object",
          required: ["blocks"],
          properties: {
            title: { type: "string" },
            author: { type: "string" },
            subject: { type: "string" },
            templatePath: { type: "string" },
            templateVariables: { type: "object", additionalProperties: { type: "string" } },
            preserveTemplateBody: { type: "boolean" },
            blocks: { type: "array", items: { type: "object" } },
          },
        },
        options: {
          type: "object",
          properties: {
            expectedSha256: { type: ["string", "null"] },
            summary: { type: "string" },
          },
        },
      },
    },
  },
  {
    name: "word_edit",
    description:
      "Edit an existing DOCX file via safe-docx with tracked changes or clean mode, stale-edit SHA-256 verification, single-writer lock, and recoverable backup.",
    inputSchema: {
      type: "object",
      required: ["targetPath", "edits"],
      properties: {
        targetPath: { type: "string" },
        edits: { type: "array", items: { type: "object" } },
        options: {
          type: "object",
          properties: {
            expectedSha256: { type: "string" },
            mode: { type: "string", enum: ["tracked", "clean"] },
            author: { type: "string" },
            summary: { type: "string" },
          },
        },
      },
    },
  },
  {
    name: "word_compare",
    description:
      "Compare original and revised DOCX versions, returning structured insertions/deletions and optionally writing a redlined DOCX.",
    inputSchema: {
      type: "object",
      required: ["originalPath", "revisedPath"],
      properties: {
        originalPath: { type: "string" },
        revisedPath: { type: "string" },
        outputPath: { type: "string" },
        options: {
          type: "object",
          properties: {
            author: { type: "string" },
            ignoreFormatting: { type: "boolean" },
            detectMoves: { type: "boolean" },
          },
        },
      },
    },
  },
  {
    name: "word_restore_revision",
    description:
      "Restore a previously backed-up DOCX revision from Cocoon's .cocoon-revisions store atomically.",
    inputSchema: {
      type: "object",
      required: ["revisionId"],
      properties: {
        revisionId: { type: "string" },
        targetPath: { type: "string", description: "Optional target path hint to locate the revision." },
      },
    },
  },
];

function requireString(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  if (typeof val !== "string" || val.trim().length === 0) {
    throw new Error(`Missing or invalid required string field '${key}'.`);
  }
  return val;
}

export async function runCliAction(
  action: string,
  payload: Record<string, unknown>,
  guard: PathGuard,
): Promise<unknown> {
  const normalized = action.trim().toLowerCase();
  switch (normalized) {
    case "word_read":
    case "read": {
      const filePath = typeof payload.path === "string" ? payload.path : requireString(payload, "targetPath");
      return readDocx(filePath, guard);
    }
    case "word_create":
    case "create": {
      const targetPath = requireString(payload, "targetPath");
      const spec = (payload.spec ?? payload) as CreateDocxSpec;
      if (!spec || !Array.isArray(spec.blocks)) {
        throw new Error("word_create requires 'spec.blocks' array.");
      }
      const options = (payload.options ?? {}) as CreateDocxOptions;
      return createDocx(targetPath, spec, guard, options);
    }
    case "word_edit":
    case "edit": {
      const targetPath = requireString(payload, "targetPath");
      const edits = payload.edits as DocxEditOperation[];
      if (!Array.isArray(edits) || edits.length === 0) {
        throw new Error("word_edit requires a non-empty 'edits' array.");
      }
      const rawOpts = (payload.options ?? {}) as Record<string, unknown>;
      const options: EditDocxOptions = {
        ...(typeof rawOpts.expectedSha256 === "string"
          ? { expectedSha256: rawOpts.expectedSha256 }
          : typeof payload.expectedSha256 === "string"
            ? { expectedSha256: payload.expectedSha256 }
            : {}),
        ...(rawOpts.mode === "tracked" || rawOpts.mode === "clean"
          ? { mode: rawOpts.mode }
          : payload.mode === "tracked" || payload.mode === "clean"
            ? { mode: payload.mode }
            : {}),
        ...(typeof rawOpts.author === "string" ? { author: rawOpts.author } : {}),
        ...(typeof rawOpts.summary === "string" ? { summary: rawOpts.summary } : {}),
      };
      return editDocx(targetPath, edits, guard, options);
    }
    case "word_compare":
    case "compare": {
      const originalPath = requireString(payload, "originalPath");
      const revisedPath = requireString(payload, "revisedPath");
      const outputPath = typeof payload.outputPath === "string" ? payload.outputPath : undefined;
      const options = (payload.options ?? {}) as CompareDocxOptions;
      return compareDocx(originalPath, revisedPath, guard, outputPath, options);
    }
    case "word_restore_revision":
    case "restore":
    case "restore_revision": {
      const revisionId = requireString(payload, "revisionId");
      const targetPath = typeof payload.targetPath === "string" ? payload.targetPath : undefined;
      return restoreRevision(revisionId, guard, targetPath);
    }
    case "word_list_revisions":
    case "list_revisions": {
      const targetPath = typeof payload.targetPath === "string" ? payload.targetPath : requireString(payload, "path");
      return listRevisions(targetPath, guard);
    }
    default:
      throw new Error(`Unknown Word adapter action: '${action}'.`);
  }
}

function serializeError(err: unknown): { code: string; message: string } {
  if (err instanceof Error) {
    const code = "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : "WORD_ADAPTER_ERROR";
    return { code, message: err.message };
  }
  return { code: "WORD_ADAPTER_ERROR", message: String(err) };
}

export async function handleMcpRequest(
  request: JsonRpcRequest,
  guard: PathGuard,
): Promise<JsonRpcResponse | null> {
  const id = request.id ?? null;
  if (request.method === "notifications/initialized" || request.method === "notifications/cancelled") {
    return null;
  }
  try {
    switch (request.method) {
      case "initialize":
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "cocoon-adapter-docx", version: "0.1.0" },
          },
        };
      case "ping":
        return { jsonrpc: "2.0", id, result: {} };
      case "tools/list":
        return { jsonrpc: "2.0", id, result: { tools: DOCX_MCP_TOOLS } };
      case "tools/call": {
        const params = request.params ?? {};
        const name = requireString(params, "name");
        const args = (params.arguments ?? {}) as Record<string, unknown>;
        try {
          const result = await runCliAction(name, args, guard);
          return {
            jsonrpc: "2.0",
            id,
            result: {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            },
          };
        } catch (toolErr) {
          const info = serializeError(toolErr);
          return {
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [{ type: "text", text: JSON.stringify({ error: info }) }],
            },
          };
        }
      }
      default:
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Method not found: ${request.method}` },
        };
    }
  } catch (err) {
    const info = serializeError(err);
    return { jsonrpc: "2.0", id, error: { code: -32603, message: info.message, data: { code: info.code } } };
  }
}

function parseRootsFromArgs(argv: string[], payload?: Record<string, unknown>): string[] {
  const roots: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--root" && argv[i + 1]) {
      roots.push(argv[++i]);
    } else if (argv[i] === "--roots" && argv[i + 1]) {
      roots.push(...argv[++i].split(",").map((s) => s.trim()).filter(Boolean));
    }
  }
  if (payload && Array.isArray(payload.approvedRoots)) {
    for (const r of payload.approvedRoots) {
      if (typeof r === "string" && r.trim()) roots.push(r.trim());
    }
  }
  const envRoots = process.env.COCOON_APPROVED_ROOTS;
  if (envRoots) {
    const splitter = envRoots.includes(path.delimiter) ? path.delimiter : ",";
    roots.push(...envRoots.split(splitter).map((s) => s.trim()).filter(Boolean));
  }
  return Array.from(new Set(roots));
}

async function readStdinAll(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function runCliEntrypoint(action: string, argv: string[]): Promise<void> {
  let rawInput = "";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--input" && argv[i + 1]) rawInput = argv[++i];
    else if (argv[i] === "--input-file" && argv[i + 1]) rawInput = await fsp.readFile(argv[++i], "utf8");
  }
  if (!rawInput && !process.stdin.isTTY) {
    rawInput = (await readStdinAll()).trim();
  }
  const payload = rawInput ? (JSON.parse(rawInput) as Record<string, unknown>) : {};
  const roots = parseRootsFromArgs(argv, payload);
  if (roots.length === 0) {
    throw new Error("No approved roots configured. Provide --roots, COCOON_APPROVED_ROOTS, or payload.approvedRoots.");
  }
  const guard = new PathGuard(roots);
  const result = await runCliAction(action, payload, guard);
  process.stdout.write(`${JSON.stringify({ ok: true, result })}\n`);
}

function runStdioMcpServer(argv: string[]): void {
  const roots = parseRootsFromArgs(argv);
  const guard = new PathGuard(roots);
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  let queue: Promise<void> = Promise.resolve();
  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    queue = queue.then(async () => {
      try {
        const req = JSON.parse(trimmed) as JsonRpcRequest;
        const resp = await handleMcpRequest(req, guard);
        if (resp) process.stdout.write(`${JSON.stringify(resp)}\n`);
      } catch (err) {
        const resp: JsonRpcResponse = {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: `Parse error: ${(err as Error).message}` },
        };
        process.stdout.write(`${JSON.stringify(resp)}\n`);
      }
    });
  });
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const cliIdx = argv.indexOf("--cli");
  if (cliIdx !== -1) {
    const action = argv[cliIdx + 1];
    if (!action) {
      process.stdout.write(`${JSON.stringify({ ok: false, error: { code: "INVALID_ARGS", message: "Missing action after --cli." } })}\n`);
      process.exitCode = 1;
      return;
    }
    try {
      await runCliEntrypoint(action, argv);
    } catch (err) {
      process.stdout.write(`${JSON.stringify({ ok: false, error: serializeError(err) })}\n`);
      process.exitCode = 1;
    }
    return;
  }
  runStdioMcpServer(argv);
}

const isDirectRun =
  typeof process.argv[1] === "string" &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isDirectRun) {
  void main();
}
