// A small MCP server for the tests. MODE changes its behaviour; STATE_FILE receives one line a start.
import { appendFileSync } from "node:fs";
import readline from "node:readline";

const mode = process.env.MODE;
const log = (line) => process.env.STATE_FILE && appendFileSync(process.env.STATE_FILE, `${line}\n`);
log(`start ${process.pid}`);
if (mode === "stubborn") {
  process.on("SIGTERM", () => log("sigterm"));
  setInterval(() => undefined, 1000);
}
if (mode === "dead") {
  process.stderr.write(`cannot start with ${process.env.TOKEN}\n`);
  process.exit(3);
}
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const text = (id, value, isError) => send({ id, result: { content: [{ type: "text", text: value }], ...(isError ? { isError } : {}) } });
const tool = (name, annotations) => ({ name, description: `Tool ${name}`, inputSchema: { type: "object", properties: {} }, annotations });
const pages = [
  [tool("echo", { readOnlyHint: true }), tool("send", { readOnlyHint: false })],
  [tool("silent"), tool("env", { readOnlyHint: true }), tool("hang", { readOnlyHint: true }), tool("crash", { readOnlyHint: true }), tool("big", { readOnlyHint: true }), tool("fails", { readOnlyHint: true }), tool("refuses", { readOnlyHint: true })],
];
if (mode === "more") pages[1].push(tool("publish"), tool("peek", { readOnlyHint: true }));
const answers = [];

readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  const { id, method, params, error, result } = JSON.parse(line);
  if (method === "initialize") {
    if (mode === "mute") return;
    if (mode === "flood") return void process.stdout.write("x".repeat(11 * 1024 * 1024));
    if (mode === "noisy") process.stdout.write("Server is listening é…\n\n{broken\n[1]\n");
    process.stderr.write("e".repeat(200_000));
    send({ id, result: { protocolVersion: mode === "future" ? "2099-01-01" : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "t", version: "1" } } });
  } else if (method === "notifications/initialized") {
    send({ id: "p", method: "ping" });
    send({ id: "r", method: "roots/list" });
  } else if (method === "notifications/cancelled") log("cancelled");
  else if (method === "tools/list") send({ id, result: params?.cursor ? { tools: pages[1] } : { tools: pages[0], nextCursor: "2" } });
  else if (method === "tools/call") {
    if (params.name === "echo") {
      const whole = Buffer.from(`${JSON.stringify({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: params.arguments.say }, { type: "image" }, { type: "text", text: "fin" }] } })}\n`);
      // Cut in the middle of the letters, as a pipe may do.
      for (let i = 0; i < whole.length; i += 7) {
        process.stdout.write(whole.subarray(i, i + 7));
        if (i % 21 === 0) await new Promise((r) => setTimeout(r, 1));
      }
    } else if (params.name === "env") text(id, JSON.stringify({ env: process.env, cwd: process.cwd(), answers }));
    else if (params.name === "crash") process.exit(1);
    else if (params.name === "big") text(id, "é".repeat(200_000));
    else if (params.name === "fails") text(id, "no such city", true);
    else if (params.name === "refuses") send({ id, error: { code: -32602, message: "city is missing" } });
    else if (params.name !== "hang") text(id, "done");
  } else if (id !== undefined && !method) answers.push({ id, code: error?.code, result });
});
