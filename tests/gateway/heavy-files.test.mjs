import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { strToU8, zipSync } from "fflate";
import { load } from "./_dist.mjs";

const { createOpener } = await load("services/files/open.js");
const { readApart } = await load("services/files/readApart.js");
const { TooLarge } = await load("services/files/formats.js");
const { writeCsv } = await load("services/files/plain.js");

const MB = 1024 * 1024;
const asked = [];
const { parse } = createOpener({
  grants: {},
  stash: { keep: (_bytes, ext) => asked.push(ext) },
  office: { openSheet: async () => assert.fail("a heavy workbook goes to nobody"), openSlides: async () => assert.fail("nor do slides") },
});
const open = (name, content) => parse(name, Buffer.from(content), true);
const tooLarge = (error) => error.code === "too_large" && /too large/.test(error.words.en) && /trop volumineux/.test(error.words.fr);

const SENTENCE = '<w:p><w:r><w:t xml:space="preserve">The pool closes at eight on Mondays. </w:t></w:r></w:p>';
const word = (body, more = {}) => zipSync({
  "[Content_Types].xml": strToU8("<Types/>"),
  "_rels/.rels": strToU8('<Relationships><Relationship Id="r1" Type="x/officeDocument" Target="word/document.xml"/></Relationships>'),
  "word/document.xml": strToU8(`<w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`),
  ...more,
});
const filled = (bytes, piece) => piece.repeat(Math.ceil(bytes / piece.length));

describe("a file that becomes far more than it is", () => {
  it("is refused before it is unpacked, whatever its kind", async () => {
    const bomb = word(filled(60 * MB, SENTENCE));
    assert.ok(bomb.length < MB, `${bomb.length} bytes`);
    for (const name of ["a.docx", "a.xlsx", "a.pptx"]) await assert.rejects(open(name, bomb), tooLarge);
    await assert.rejects(open("a.docx", word(SENTENCE, { "word/media/a.bin": new Uint8Array(260 * MB) })), tooLarge);
    assert.deepEqual(asked, []);
  });

  it("is refused when it has millions of lines or cells, not called damaged", async () => {
    await assert.rejects(open("a.csv", "a,b\n".repeat(2_000_000)), tooLarge);
    await assert.rejects(open("a.csv", "1,".repeat(1_100_000)), tooLarge);
    await assert.rejects(open("a.csv", "ab\n".repeat(250_000)), tooLarge);
    await assert.rejects(open("a.csv", `"${"\n".repeat(10)}",`.repeat(1_100_000)), tooLarge);
    await assert.rejects(open("a.md", "ab\n".repeat(300_000)), tooLarge);
  });

  it("is stopped when it takes too long or too much memory", async () => {
    await assert.rejects(readApart("a.md", Buffer.from("Hello"), "k", { ms: 1, mb: 500 }), TooLarge);
    await assert.rejects(readApart("a.docx", Buffer.from(word(filled(20 * MB, "<w:p/>"))), "k", { ms: 60_000, mb: 40 }), TooLarge);
    // The next one is read.
    assert.equal((await open("b.txt", "Hello")).content.blocks[0].runs[0].text, "Hello");
  });
});

describe("a file full of signs that never close", () => {
  const html = (body) => `Content-Type: text/html\n\n${body}`;
  const texts = [
    ["a.md", (n) => "**a __b ".repeat(n)],
    ["a.md", (n) => "*a _b ".repeat(n)],
    ["a.md", (n) => `${"*".repeat(8 * n)}b`],
    ["a.md", (n) => "![a](b ".repeat(n)],
    ["a.md", (n) => "<u>`[".repeat(n)],
    ["a.md", (n) => `# a${" ".repeat(8 * n)}b`],
    ["a.md", (n) => `a|b\n${" ".repeat(8 * n)}b`],
    ["a.txt", (n) => `a${" ".repeat(8 * n)}b`],
    ["a.csv", (n) => ' "a'.repeat(n)],
    ["a.csv", (n) => ` "${'""'.repeat(4 * n)}`],
    ["a.csv", (n) => ` "${"a".repeat(8 * n)}`],
    ["a.eml", (n) => html("<style>".repeat(n))],
    ["a.eml", (n) => html("<br".repeat(2 * n))],
    ["a.eml", (n) => html(`${"</td>".repeat(n)}b`)],
  ];
  const timeOf = async (name, text) => {
    const since = performance.now();
    const { content } = await open(name, text);
    assert.ok(content.blocks?.length === 1 || content.email || content.sheets, name);
    return performance.now() - since;
  };

  it("opens, and four times the length takes about four times as long", async () => {
    for (const [name, text] of texts) {
      // Two texts, since one that was just read is not read again.
      const small = Math.min(await timeOf(name, text(40_000)), await timeOf(name, `${text(40_000)}.`));
      const large = await timeOf(name, text(160_000));
      // The start of the thread counts in both. With the square of the length: sixteen times, and minutes.
      assert.ok(large < 9 * small, `${name} ${text(3)}: ${Math.round(small)} ms, then ${Math.round(large)} ms`);
    }
  });

  it("keeps its words, with every sign that is not a mark", async () => {
    const wordsOf = async (text) => (await open("a.md", text)).content.blocks.flatMap((b) => b.runs.map((r) => r.text)).join("");
    for (const text of ["**a __b ".repeat(5_000), `*a [b](c <u> \`d${" **e __f [g".repeat(5_000)}`]) assert.ok((await wordsOf(text)) === text, text.slice(0, 40));
  });
});

describe("a large file that a person has", () => {
  it("opens, and leaves the app free meanwhile", async () => {
    let turns = 0;
    const beat = setInterval(() => (turns += 1), 5);
    const { content } = await open("a.docx", word(filled(4 * MB, SENTENCE)));
    clearInterval(beat);
    assert.ok(content.blocks.length > 40_000);
    assert.ok(turns > 5, `${turns} turns`);
    assert.equal(asked.at(-1), ".docx");
  });

  it("keeps every row of a long list", async () => {
    const { content } = await open("a.csv", `Name;Amount\n${"Ana;9 600,00\n".repeat(150_000)}`);
    const { rows } = content.sheets[0];
    assert.deepEqual([rows.length, rows.at(-1).map((c) => c.value)], [150_001, ["Ana", 9600]]);
    assert.equal(writeCsv(content.sheets[0]).toString().split("\n").filter(Boolean).length, 150_001);
  });

  it("gives back pictures as bytes, and a damaged file is called damaged", async () => {
    const picture = '<w:p><w:r><w:drawing><wp:inline xmlns:wp="p"><a:blip xmlns:a="a" xmlns:r="r" r:embed="rId1"/></wp:inline></w:drawing></w:r></w:p>';
    const { assets } = await open("a.docx", word(picture, {
      "word/_rels/document.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Type="x/image" Target="media/a.png"/></Relationships>'),
      "word/media/a.png": new Uint8Array([1, 2, 3]),
    }));
    assert.ok(Buffer.isBuffer(assets[0].bytes));
    assert.deepEqual([...assets[0].bytes], [1, 2, 3]);
    await assert.rejects(open("a.docx", "not an archive"), (error) => error.code !== "too_large" && /“a\.docx”/.test(error.words.en));
  });

  it("several at once wait for their turn, and all come", async () => {
    const all = await Promise.all(Array.from({ length: 7 }, (_, i) => open(`${i}.txt`, `File ${i}`)));
    assert.deepEqual(all.map((one) => one.content.blocks[0].runs[0].text), Array.from({ length: 7 }, (_, i) => `File ${i}`));
  });
});
