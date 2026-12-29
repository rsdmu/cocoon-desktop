// A text or a Markdown file that is saved again: what the person did not touch stays letter for letter.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { decode, readMarkdown, readText } = await load("services/files/plain.js");
const { writeBack } = await load("services/files/plainBack.js");
const { keyFor } = await load("services/files/stash.js");

/** The file saved after `change`, as it is written. */
function saved(text, change = () => {}, format = "md") {
  const bytes = Buffer.from(text);
  const key = keyFor(bytes);
  const blocks = (format === "md" ? readMarkdown : readText)(decode(bytes).text, key);
  change(blocks);
  const { bytes: out, lost } = writeBack(blocks, { bytes, key }, format);
  return { text: out.toString("utf8"), lost };
}
const wordsOf = (block) => block.runs.map(({ text }) => text).join("");
/** In the block that holds `was`, these words become others. */
const says = (was, now) => (blocks) => {
  const run = blocks.flatMap(({ runs = [] }) => runs).find(({ text }) => text.includes(was));
  run.text = run.text.replace(was, now);
};
const NOTES = `---
title: Garden
tags: [a, b]
---

#### Rules

See [the site](https://x.org/a_b) and \`snake_case\`, or [the map][1].
A second line.

* one
- [ ] Buy *seeds*
- [x] Dig

\`\`\`js
let x = *1*;

  y();
\`\`\`

---

![A plan](plan.png)

[1]: https://map.org
`;

describe("a Markdown file", () => {
  it("that nobody changed is the same, whatever it holds", () => {
    for (const text of [NOTES, NOTES.replace(/\n/g, "\r\n"), `\ufeff${NOTES}`, NOTES.trimEnd(), "a\n\n\n\nb\n\n\n"]) assert.deepEqual(saved(text), { text, lost: false });
  });

  it("changes where it was changed, and nowhere else", () => {
    for (const [was, now, line, after] of [
      ["Rules", "The rules", "#### Rules", "#### The rules"],
      ["A second", "The second", "[the map][1].\nA second line.", "[the map][1]. The second line."],
      ["seeds", "two seeds", "- [ ] Buy *seeds*", "- [ ] Buy *two seeds*"],
      ["one", "1", "* one", "* 1"],
      ["y()", "z()", "  y();", "  z();"],
    ]) assert.deepEqual(saved(NOTES, says(was, now)), { text: NOTES.replace(line, after), lost: false }, was);
  });

  it("says when a link of a changed paragraph has no place any more", () => {
    const { text, lost } = saved(NOTES, says("site (https://x.org/a_b)", "site, there"));
    assert.equal(lost, true);
    assert.match(text, /See the site, there and `snake_case`/);
  });

  it("takes new blocks, and lets others go, between those that stay", () => {
    const added = saved("# A\nText.\n\n- one\n- two\n", (blocks) => blocks.splice(1, 0, { id: "b_new", type: "paragraph", runs: [{ text: "New." }], author: "user" }));
    assert.equal(added.text, "# A\n\nNew.\n\nText.\n\n- one\n- two\n");
    assert.equal(saved("# A\n\nText.\n\n---\n\n- one\n- two\n", (blocks) => blocks.splice(blocks.findIndex((b) => wordsOf(b) === "one"), 1)).text, "# A\n\nText.\n\n---\n\n- two\n");
  });
});

describe("a block that is moved", () => {
  const move = (from, to) => (blocks) => blocks.splice(to, 0, ...blocks.splice(from, 1));
  it("leaves the others apart, in both formats", () => {
    for (const format of ["md", "txt"]) for (const [from, to, after] of [[2, 0, "Three.\n\nOne.\n\nTwo.\n"], [0, 2, "Two.\n\nThree.\n\nOne.\n"], [1, 0, "Two.\n\nOne.\n\nThree.\n"]]) assert.equal(saved("One.\n\nTwo.\n\nThree.\n", move(from, to), format).text, after, `${format} ${from} ${to}`);
  });

  it("takes along what stood before it, and what stood elsewhere stays there", () => {
    assert.equal(saved("One.\n\n---\n\nTwo.\n\nThree.\n", move(2, 0)).text, "Three.\n\nOne.\n\n---\n\nTwo.\n");
    assert.equal(saved("\n\nOne.\n\nTwo.\n", (blocks) => blocks.shift()).text, "Two.\n", "no empty line at the top");
  });
});

it("a table keeps the way its columns stand", () => {
  const text = "| Item | Cost |\n|:-----|-----:|\n| Rent | 900 |\n";
  assert.equal(saved(text, (blocks) => (blocks[0].rows[0][1] = "950")).text, text.replace("900", "950"));
});

describe("a text file", () => {
  it("keeps its empty lines, its spaces and the way its lines end", () => {
    const text = "Dear all,\r\n\r\n\r\n   Item   1\r\n\tItem 2\r\n   \r\nBye\r\n\r\n";
    assert.equal(saved(text, () => {}, "txt").text, text);
    assert.equal(saved(text, says("Bye", "Bye now"), "txt").text, text.replace("Bye", "Bye now"));
  });
});
