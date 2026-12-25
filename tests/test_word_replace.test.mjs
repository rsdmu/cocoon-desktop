import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PathGuard, createDocx, editDocx, readDocx } from "../packages/adapters/docx/dist/index.js";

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

  it("refuses a unique edit when the text is there more than once, in one paragraph or in two", async () => {
    const edit = (file, more) => editDocx(file, [{ kind: "replace_text", findText: "30 days", replaceText: "45 days", ...more }], guard, { mode: "clean" });
    const twice = "Pay in 30 days, or in 30 days after the notice.";
    const inOne = await write("one.docx", twice);
    const inTwo = await write("two.docx", "Pay in 30 days.", "Answer in 30 days.");
    // Straight quotes find curly ones, so both of these count.
    const quoted = await write("quoted.docx", "The “Town” and the “Town” sign.", 'The "Town" pays.');

    await assert.rejects(edit(inOne), /2 places/);
    await assert.rejects(edit(inOne, { occurrence: "unique" }), /2 places/);
    const [{ id }] = (await readDocx(inOne, guard)).paragraphs;
    await assert.rejects(edit(inOne, { paragraphId: id }), /2 places/);
    await assert.rejects(edit(inTwo), /2 places/);
    await assert.rejects(edit(quoted, { findText: '"Town"' }), /3 places/);
    assert.equal(await textOf(inOne), twice);

    await edit(inOne, { findText: "30 days after" });
    assert.equal(await textOf(inOne), "Pay in 30 days, or in 45 days the notice.");
    await edit(await write("first.docx", twice), { occurrence: "first" });
    assert.equal(await textOf(path.join(dir, "first.docx")), "Pay in 45 days, or in 30 days after the notice.");
    await edit(await write("all.docx", twice), { occurrence: "all" });
    assert.equal(await textOf(path.join(dir, "all.docx")), "Pay in 45 days, or in 45 days after the notice.");
  });
});
