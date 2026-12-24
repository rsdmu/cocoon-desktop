/**
 * Calculator: a Model Context Protocol server over stdio, one JSON-RPC message a line.
 * Plain Node, no dependency, no network, no file.
 */
import { callTool, tools } from "./tools.mjs";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_LINE = 1_000_000;

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const fail = (id, code, message) => send({ id, error: { code, message } });
const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

const methods = {
  initialize: (params) => ({
    protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
    capabilities: { tools: {} },
    serverInfo: { name: "calculator", title: "Calculator", version: "1.0.0" },
    instructions: "Use these tools for any sum, conversion or number of days, and copy the result exactly.",
  }),
  ping: () => ({}),
  "tools/list": () => ({ tools: tools.map(({ run: _run, ...tool }) => tool) }),
  "tools/call": (params) => {
    const tool = tools.find((one) => one.name === params.name);
    if (!tool) throw Object.assign(new Error("Unknown tool"), { code: -32602 });
    const args = params.arguments ?? {};
    if (!isObject(args)) throw Object.assign(new Error("Arguments must be an object"), { code: -32602 });
    return callTool(tool, args);
  },
};

function receive(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    fail(null, -32700, "Parse error");
    return;
  }
  const { id, method } = isObject(message) ? message : {};
  const validId = typeof id === "string" || typeof id === "number";
  if (!isObject(message) || message.jsonrpc !== "2.0" || typeof method !== "string") {
    // An answer to a request we never made needs no answer.
    if (isObject(message) && ("result" in message || "error" in message)) return;
    fail(validId ? id : null, -32600, "Invalid request");
    return;
  }
  if (id === undefined) return;
  if (!validId) return fail(null, -32600, "Invalid request");
  if (!Object.hasOwn(methods, method)) return fail(id, -32601, "Method not found");
  const params = message.params ?? {};
  if (!isObject(params)) return fail(id, -32602, "Params must be an object");
  try {
    send({ id, result: methods[method](params) });
  } catch (error) {
    fail(id, error.code === -32602 ? -32602 : -32603, error.code === -32602 ? error.message : "Internal error");
  }
}

let buffer = "";
let dropping = false;
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
    const line = buffer.slice(0, end).trim();
    buffer = buffer.slice(end + 1);
    if (dropping) dropping = false;
    else if (line) receive(line);
  }
  if (buffer.length > MAX_LINE) {
    if (!dropping) fail(null, -32600, "Message too long");
    dropping = true;
    buffer = "";
  }
});
// The other side closed: nothing is left to do.
process.stdout.on("error", () => process.exit(0));
