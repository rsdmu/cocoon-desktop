import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PathGuard, createDocx, readDocx } from "../packages/adapters/docx/dist/index.js";

const WORD_CLI = fileURLToPath(new URL("../packages/adapters/docx/dist/mcpServer.js", import.meta.url));

describe("Replacing text in a Word file", () => {
  let dir;
  let guard;

  const write = async (name, ...paragraphs) => {
    const file = path.join(dir, name);
    await createDocx(file, { blocks: paragraphs.map((text) => ({ kind: "paragraph", text })) }, guard);
    return file;
  };
  const textOf = async (file) => (await readDocx(file, guard)).plainText;

  before(async () => {
    dir = await fsp.mkdtemp(path.join(os.tmpdir(), "cocoon-word-replace-"));
    guard = new PathGuard([dir]);
  });
  after(() => fsp.rm(dir, { recursive: true, force: true }));

  it("fills a template once, even when a value contains its own token", async () => {
    const templatePath = await write("template.docx", "Dear {{name}}, {{name}}!", "Total: {{sum}}");
    const targetPath = path.join(dir, "letter.docx");
    const spec = { templatePath, templateVariables: { name: "Ms {{name}}", sum: "{{sum}}" }, blocks: [] };
    // In its own process: a loop without end would also stop the clock of this test.
    const run = spawnSync(
      process.execPath,
      [WORD_CLI, "--cli", "word_create", "--roots", dir, "--input", JSON.stringify({ targetPath, spec })],
      { encoding: "utf8", timeout: 20_000 },
    );
    assert.equal(run.signal, null, "The template was never finished");
    assert.equal(run.status, 0, run.stderr);
    assert.equal(await textOf(targetPath), "Dear Ms {{name}}, Ms {{name}}!\nTotal: {{sum}}");
  });
});
