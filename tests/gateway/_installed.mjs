// The whole of Cocoon in this process, as its settings page uses it: a model is installed, changed and put back by its own addresses.
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { load } from "./_dist.mjs";

const { compose } = await load("services/compose.js");
const { createNodeHost } = await load("services/hostNode.js");
const { createFileKeeper } = await load("gateway/keeper.js");

/** Those that a test has not closed yet. */
export const open = new Set();

export async function cocoonAt(dataDir) {
  const cocoon = compose({ dataDir, ownDataDir: true, host: createNodeHost(async () => {}), keeper: createFileKeeper(dataDir), version: "9.9.9", model: "local", ports: { port: 0, wordPort: 0, phonePort: 0 } });
  open.add(cocoon);
  const { url } = await cocoon.start();
  const call = async (method, route, body, token) => {
    const answer = await fetch(new URL(url).origin + route, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
    const text = await answer.text();
    assert.ok(answer.ok, `${route} ${answer.status} ${text}`);
    return text && JSON.parse(text);
  };
  const { token } = await call("POST", "/api/hello", { key: new URL(url).hash.replace(/^#k=/, ""), kind: "browser", name: "T" });
  const api = (method, route, body) => call(method, route, body, token);
  const failures = [];
  cocoon.services.system.onModel((_, progress) => progress?.phase === "error" && failures.push(progress));
  let working = false;
  cocoon.services.system.onModel((_, progress) => (working = progress !== null));
  return {
    failures,
    status: () => api("GET", "/api/model"),
    async prepare(body = {}, { until } = {}) {
      working = true;
      await api("POST", "/api/model/prepare", body);
      if (until) {
        while (!until()) await wait(10);
        await api("POST", "/api/model/cancel");
      }
      while (working) await wait(10);
      return api("GET", "/api/model");
    },
    back: () => api("POST", "/api/model/rollback"),
    /** A question in a new conversation, and its answer once it is over, well or not. */
    async ask(text) {
      const { id } = await api("POST", "/api/sessions", {});
      const { assistant } = await api("POST", `/api/sessions/${id}/messages`, { text });
      for (;;) {
        const { messages } = await api("GET", `/api/sessions/${id}`);
        const answer = messages.find((one) => one.id === assistant.id);
        if (!["streaming", "waiting"].includes(answer.status)) return answer;
        await wait(20);
      }
    },
    async close() {
      open.delete(cocoon);
      await cocoon.dispose();
    },
  };
}
