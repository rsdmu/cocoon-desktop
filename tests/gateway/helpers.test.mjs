// The programs that read and write files beside Cocoon: what they say comes whole.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { AdapterBridge } = await load("adapterBridge.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-helpers-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** A bridge whose Word helper is this script. */
function bridgeTo(script) {
  const docxCliPath = path.join(dir, "helper.cjs");
  fs.writeFileSync(docxCliPath, script);
  return new AdapterBridge({ docxCliPath, dataDir: dir });
}

describe("a helper beside Cocoon", () => {
  it("keeps every letter with an accent, also when its bytes come in two pieces", async () => {
    const bridge = bridgeTo(`
      const bytes = Buffer.from(JSON.stringify({ ok: true, text: "Été à Québec" }), "utf8");
      const say = (at) => at < bytes.length && process.stdout.write(bytes.subarray(at, at + 1), () => setTimeout(say, 5, at + 1));
      say(0);
    `);
    const { json } = await bridge.runDocxCli("one", "read", [], {});
    assert.equal(json.text, "Été à Québec");
  });

  it("in Python leaves nothing beside the files of Cocoon", async (t) => {
    const python = [process.env.COCOON_PYTHON_BIN, ...(process.env.PATH ?? "").split(path.delimiter).flatMap((one) => ["python3", "python.exe"].map((name) => path.join(one, name)))].find((one) => one && fs.existsSync(one));
    if (!python) return t.skip("no Python here");
    const adapters = path.join(dir, "python_runtime", "cocoon_adapters");
    fs.mkdirSync(adapters, { recursive: true });
    for (const [name, text] of [["__init__.py", ""], ["words.py", "OK = '{\"ok\": true}'"], ["cli.py", "from cocoon_adapters.words import OK\nprint(OK)"]]) fs.writeFileSync(path.join(adapters, name), text);
    const before = process.env.COCOON_PYTHON_BIN;
    delete process.env.COCOON_PYTHON_BIN;
    try {
      const bridge = new AdapterBridge({ pythonBin: python, pythonPath: path.dirname(adapters), dataDir: path.join(dir, "data"), tessdataDir: dir, binDir: dir, cocoonRoot: dir });
      assert.equal((await bridge.runPythonAdapter("one", "read", {})).json?.ok, true);
    } finally {
      if (before !== undefined) process.env.COCOON_PYTHON_BIN = before;
    }
    assert.deepEqual(fs.readdirSync(adapters).sort(), ["__init__.py", "cli.py", "words.py"]);
    assert.ok(fs.existsSync(path.join(dir, "data", "cache", "python")), "and it is not compiled again each time");
  });

  it("the assistant gives its memory back when nothing is asked of it, and not in the middle of an answer", async () => {
    const bridge = bridgeTo("");
    let stopped = 0;
    bridge.runtime = { stop: async () => { stopped += 1; } };
    bridge.activeAbortControllers.set("r_1", new AbortController());
    await bridge.rest();
    assert.equal(stopped, 0);
    bridge.activeAbortControllers.clear();
    await bridge.rest();
    assert.deepEqual([stopped, bridge.isAway], [1, false], "there was none to put away");
    bridge.warm = { key: "k", loading: false, ready: Promise.resolve() };
    await bridge.rest();
    await bridge.rest();
    assert.deepEqual([bridge.warm, bridge.isAway], [null, true]);
  });
});
