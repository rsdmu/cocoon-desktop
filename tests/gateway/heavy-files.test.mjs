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
    const slow = Buffer.from("![a](".repeat(12_000));
    await assert.rejects(readApart("a.md", slow, "k", { ms: 500, mb: 500 }), TooLarge);
    await assert.rejects(readApart("a.docx", Buffer.from(word(filled(20 * MB, "<w:p/>"))), "k", { ms: 60_000, mb: 40 }), TooLarge);
    // The next one is read.
    assert.equal((await open("b.txt", "Hello")).content.blocks[0].runs[0].text, "Hello");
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
