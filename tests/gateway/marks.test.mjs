import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { fileRunsOf, runsOf } = await import("@cocoon/shared");
const { blocksOf } = await load("gateway/engine/markdown.js");

/** What the marks mean, said in one line. It is right, and far too slow on a long text whose marks never close. */
const MEANING = /(\*\*\*|___)(?=\S)(.+?)(?<=\S)\1|(\*\*|__)(?=\S)(.+?)(?<=\S)\3|(?<![\w*])([*_])(?=\S)([^*_]+?)(?<=\S)\5(?![\w*])/g;
function meant(text) {
  const runs = [];
  let at = 0;
  for (const m of text.matchAll(MEANING)) {
    if (m.index > at) runs.push({ text: text.slice(at, m.index) });
    runs.push({ text: m[2] ?? m[4] ?? m[6], ...(m[6] ? {} : { bold: true }), ...(m[4] ? {} : { italic: true }) });
    at = m.index + m[0].length;
  }
  if (at < text.length || !runs.length) runs.push({ text: text.slice(at) });
  return runs;
}

describe("bold and italic words", () => {
  it("are read as a person would", () => {
    const said = (text) => runsOf(text).map((r) => `${r.bold ? "B" : ""}${r.italic ? "I" : ""}:${r.text}`);
    assert.deepEqual(said("Pay **$40** by *Friday*, ***please***."), [":Pay ", "B:$40", ": by ", "I:Friday", ":, ", "BI:please", ":."]);
    assert.deepEqual(said("the file_name_2 and 3 * 4 * 5"), [":the file_name_2 and 3 * 4 * 5"]);
    assert.deepEqual(said("**never closed, _nor this"), [":**never closed, _nor this"]);
    assert.deepEqual(said("**one\ntwo**"), [":**one\ntwo**"]);
  });

  it("with a <br> between them, are on two lines", () => {
    const said = (text) => runsOf(text).map((r) => (r.bold ? `**${r.text}**` : r.text)).join("");
    for (const text of ["Warmly,<br>Our team", "Warmly,<br/>Our team", "Warmly,<BR /> Our team", "Warmly, <br>Our team"]) assert.equal(said(text), "Warmly,\nOur team", text);
    assert.equal(said("**Warmly,**<br>Our team"), "**Warmly,**\nOur team");
    for (const text of ["Write the <br> tag here.", "Write `<br>` here.", "a < b", "<broad>"]) assert.equal(said(text), text);
  });

  it("are read in a file as other programs write them", () => {
    const said = (text) => fileRunsOf(text).map((r) => `${r.bold ? "B" : ""}${r.italic ? "I" : ""}:${r.text}`);
    assert.deepEqual(said("un*believ*able, *file_name* and snake_case_name"), [":un", "I:believ", ":able, ", "I:file_name", ": and snake_case_name"]);
    assert.deepEqual(said("**Pay by *Friday* noon**"), ["B:Pay by ", "BI:Friday", "B: noon"]);
    assert.deepEqual(said("*Pay **by Friday** noon*"), ["I:Pay ", "BI:by Friday", "I: noon"]);
    assert.deepEqual(said("*one***two** 3 * 4 *, **never closed"), ["I:one", "B:two", ": 3 * 4 *, **never closed"]);
    assert.deepEqual(said("x_y_ and __init__, a__b__"), [":x_y_ and ", "B:init", ":, a__b__"]);
  });

  it("mean the same on any text", () => {
    const pieces = ["*", "*", "_", "_", "**", "__", "***", "___", " ", " ", "a", "é", "b", "1", "\n", "\r", "\u2028", "\u00a0", ".", "🙂"];
    let seed = 11;
    const next = (n) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * n) % n;
    for (let i = 0; i < 60_000; i += 1) {
      const text = Array.from({ length: 1 + next(14) }, () => pieces[next(pieces.length)]).join("");
      assert.deepEqual(runsOf(text), meant(text), JSON.stringify(text));
    }
  });

  it("take the time of their length when no mark closes", () => {
    const since = performance.now();
    for (const text of ["*_".repeat(200_000), "**a ".repeat(100_000), "**a\n".repeat(50_000), `# a${" ".repeat(400_000)}b`, `- ${" ".repeat(400_000)}b\ra`]) blocksOf(text);
    // Before: some minutes.
    assert.ok(performance.now() - since < 8000, `${Math.round(performance.now() - since)} ms`);
  });
});
