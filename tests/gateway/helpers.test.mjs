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
});
