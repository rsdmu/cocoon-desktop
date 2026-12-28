// Cocoon as `npm run serve` starts it, with a false Google on this computer: nothing goes out, no browser opens.
// What would have left is written, one line each, in `left.jsonl` beside the data. On the entry, « late »: eleven minutes pass;
// « hold » and « go »: the assistant thinks and writes nothing, then goes on; a line of JSON: Cocoon proposes these
// changes on the document in sight, as its assistant would, or tells the windows how the
// download of the assistant goes, or an event of the gateway as it is.
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import readline from "node:readline";
import { parseArgs } from "node:util";
import { load } from "../gateway/_dist.mjs";

const { values } = parseArgs({ options: { port: { type: "string" }, data: { type: "string" }, model: { type: "string" }, "no-open": { type: "boolean" } } });
const left = path.join(path.dirname(values.data), "left.jsonl");

const realFetch = globalThis.fetch;
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
// Before the gateway is read: it takes the `fetch` of the program.
globalThis.fetch = async (address, init = {}) => {
  const url = new URL(address);
  if (url.hostname === "127.0.0.1") return realFetch(address, init);
  switch (`${url.hostname}${url.pathname}`) {
    case "oauth2.googleapis.com/token":
      return json({ access_token: "test-access", refresh_token: "test-refresh", expires_in: 86_400 });
    case "oauth2.googleapis.com/revoke":
      return json({});
    case "openidconnect.googleapis.com/v1/userinfo":
      return json({ email: "marie@example.com" });
    case "gmail.googleapis.com/gmail/v1/users/me/messages/send":
      fs.appendFileSync(left, `${JSON.stringify({ kind: "email", raw: JSON.parse(String(init.body)).raw })}\n`);
      return json({ id: "sent" });
    case "www.googleapis.com/upload/drive/v3/files":
      fs.appendFileSync(left, `${JSON.stringify({ kind: "file", raw: Buffer.from(init.body).toString("base64url") })}\n`);
      return json({ id: "file" });
    default:
      throw new Error(`The tests reach nothing else: ${url.origin}${url.pathname}`);
  }
};

// A slow computer: the scripted assistant waits for « go » before its first word.
let going = Promise.resolve();
let go = () => undefined;
globalThis.untilGo = (signal) => Promise.race([going, new Promise((_, stop) => signal.addEventListener("abort", () => stop(signal.reason), { once: true }))]);
const THINKS = "async generate({ system, messages, signal, onDelta }) {";
registerHooks({
  load(url, context, next) {
    const found = next(url, context);
    if (!url.endsWith("/engine/scripted.js")) return found;
    const source = String(found.source);
    if (!source.includes(THINKS)) throw new Error("The scripted assistant has changed: account.mjs cannot hold it.");
    return { ...found, source: source.replace(THINKS, `${THINKS} await globalThis.untilGo(signal);`) };
  },
});

/** The person says yes on the page of Google. */
async function signIn(address) {
  const asked = new URL(address).searchParams;
  const back = new URL(asked.get("redirect_uri"));
  back.search = new URLSearchParams({ state: asked.get("state"), code: "test-code" }).toString();
  setTimeout(() => void realFetch(back).catch(() => undefined), 50);
}

const realNow = Date.now;
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (line === "late") Date.now = () => realNow() + 11 * 60_000;
  else if (line === "hold") going = new Promise((done) => { go = done; });
  else if (line === "go") go();
  else tell(JSON.parse(line));
});

const { compose } = await load("services/compose.js");
const { createNodeHost } = await load("services/hostNode.js");
const { createFileKeeper } = await load("gateway/index.js");
const cocoon = compose({
  dataDir: values.data, ownDataDir: true, host: createNodeHost(signIn), keeper: createFileKeeper(values.data),
  version: "0.0.0", model: "scripted", ports: { port: Number(values.port), wordPort: 0, phonePort: 0 }, client: { kind: "browser", name: "Cocoon" },
});
/** With the services of the gateway: the scripted assistant never fills a form, and is never downloaded. */
function tell({ download, event, sessionId, ops }) {
  const { bus, docs, sessions, system } = cocoon.services;
  if (event) return bus.emit(event);
  if (download) return bus.emit({ type: "model", status: { ...system.model(), ...download.status }, progress: download.progress });
  docs.propose({ docId: sessions.get(sessionId).activeDocId, sessionId, messageId: "m_test", summary: "", ops });
}
process.on("SIGTERM", () => void cocoon.dispose().finally(() => process.exit(0)));
const { url } = await cocoon.start();
process.stdout.write(`${JSON.stringify({ url })}\n`);
