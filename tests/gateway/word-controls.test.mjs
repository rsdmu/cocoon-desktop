// Content controls: the boxes of a Word form. They are read, answered and kept.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { load } from "./_dist.mjs";

const { openDocx } = await load("services/files/docxRead.js");
const { syncDocx } = await load("services/files/docxSync.js");

const ASK = "Click or tap here to enter text.";
const GREY = '<w:rPr><w:rStyle w:val="PlaceholderText"/></w:rPr>';
const r = (text, look = "") => `<w:r>${look}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (...inside) => `<w:p>${inside.join("")}</w:p>`;
const control = (content, props = "") => `<w:sdt><w:sdtPr>${props}<w:showingPlcHdr/><w:text/></w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`;
const answeredControl = (content, props = "") => control(content, props).replace("<w:showingPlcHdr/>", "");
const cell = (...inside) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${inside.join("")}</w:tc>`;
const row = (...cells) => `<w:tr>${cells.join("")}</w:tr>`;
const table = (...rows) => `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>${rows.join("")}</w:tbl>`;

const word = (...body) => Buffer.from(zipSync(Object.fromEntries(Object.entries({
  "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  "word/document.xml": `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr/></w:body></w:document>`,
}).map(([name, text]) => [name, strToU8(text)]))));

const words = (block) => (block.type === "table" ? [block.headers, ...block.rows] : block.runs.map((one) => one.text).join(""));
const read = (bytes) => openDocx(bytes, "k").content.blocks;
const bodyOf = (bytes) => /<w:body>(.*)<w:sectPr\/>/s.exec(strFromU8(unzipSync(bytes)["word/document.xml"]))[1];
/** Opens the file, lets `change` write in its blocks, saves it, and gives its body. */
const written = (bytes, change) => {
  const saved = syncDocx(bytes, "k", structuredClone(read(bytes)).map((block, i) => change(block, i) ?? block), () => null).bytes;
  return { body: bodyOf(saved), blocks: read(saved).map(words) };
};
const say = (text) => (block) => ({ ...block, runs: [{ text }] });
const put = (at, col, text) => (block) => (block.type === "table" ? (at ? { ...block, rows: block.rows.map((one, i) => (i === at - 1 ? one.with(col, text) : one)) } : { ...block, headers: block.headers.with(col, text) }) : block);

describe("content controls of a Word file", () => {
  it("are read wherever they stand: around words, a paragraph, a cell, a row", () => {
    const bytes = word(p(r("Phone: "), control(r(ASK, GREY))), control(p(r(ASK, GREY))), table(row(cell(p(r("School"))), control(cell(p(r(ASK, GREY))))), control(row(cell(p(r("Town"))), cell(p(r("Laval")))))));
    assert.deepEqual(read(bytes).map(words), [`Phone: ${ASK}`, ASK, [["School", ASK], ["Town", "Laval"]]]);
  });

  it("an answer takes the place of the words that ask, in the control, without their grey and their mark", () => {
    const { body, blocks } = written(word(p(r("Phone: "), control(r(ASK, GREY), '<w:tag w:val="phone"/>'))), say("Phone: 514 text 0199"));
    assert.deepEqual(blocks, ["Phone: 514 text 0199"]);
    assert.equal(body, p('<w:r><w:t xml:space="preserve">Phone: </w:t></w:r>', answeredControl(r("514 text 0199"), '<w:tag w:val="phone"/>')));
  });

  it("the same in a control around a paragraph, a paragraph of a cell, and a cell", () => {
    assert.equal(written(word(control(p(r(ASK, GREY)))), say("None")).body, answeredControl(p(r("None"))));
    const form = (inCell, around) => word(table(row(cell(p(r("Email"))), cell(inCell)), row(cell(p(r("School"))), around)));
    const bytes = form(control(p(r(ASK, GREY))), control(cell(p(r(ASK, GREY)))));
    assert.equal(written(bytes, put(0, 1, "ana@example.org")).body, bodyOf(form(answeredControl(p(r("ana@example.org"))), control(cell(p(r(ASK, GREY)))))));
    assert.equal(written(bytes, put(1, 1, "Les Pins")).body, bodyOf(form(control(p(r(ASK, GREY))), answeredControl(cell(p(r("Les Pins")))))));
  });

  it("an answer has the look its control keeps for it, and none of the data it was tied to", () => {
    const bold = "<w:rPr><w:b/></w:rPr>";
    const tied = '<w:dataBinding w:xpath="/a" w:storeItemID="{1}"/>';
    const { body } = written(word(p(control(r(ASK, GREY), `${bold}${tied}`))), (block) => ({ ...block, runs: [{ text: "Ana", bold: true }] }));
    assert.equal(body, p(answeredControl(r("Ana", bold), bold)));
  });

  it("a change beside a control leaves it as it was, still asking or tied to its data", () => {
    const tied = answeredControl(r("Laval"), '<w:dataBinding w:xpath="/a" w:storeItemID="{1}"/>');
    const { body } = written(word(p(r("Phone: "), control(r(ASK, GREY)), r(" Town: "), tied)), say(`Telephone: ${ASK} Town: Laval`));
    assert.equal(body, p(r("Telephone: "), control(r(ASK, GREY)), r(" Town: "), tied));
  });

  it("the answer of an old form field goes between its marks", () => {
    const mark = (type) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
    const { body, blocks } = written(word(p(r("Town: "), mark("begin"), "<w:r><w:instrText> FORMTEXT </w:instrText></w:r>", mark("separate"), r("\u2002\u2002\u2002"), mark("end"))), say("Town: Laval"));
    assert.deepEqual(blocks, ["Town: Laval"]);
    assert.match(body, /begin.*FORMTEXT.*separate.*Laval.*end/);
  });

  it("links stay links, and two controls side by side stay two", () => {
    const link = '<w:hyperlink w:anchor="top">';
    const bytes = word(p(r("See "), `${link}${r("the first page")}</w:hyperlink>`), p(answeredControl(r("Ana")), answeredControl(r("Ruiz"))));
    const { body } = written(bytes, (block, i) => ({ ...block, runs: [{ text: i ? "AnaMaria" : "See the last page" }] }));
    assert.equal(body, p(r("See "), `${link}${r("the last page")}</w:hyperlink>`) + p(answeredControl(r("Ana")), answeredControl(r("Maria"))));
  });

  it("rows come and go in a table with controls, and none slips into another one's control", () => {
    const plain = (name) => row(cell(p(r(name))), cell(p(r("1"))));
    const bytes = word(table(plain("a"), control(plain("b") + plain("c")), plain("d")));
    const rows = (...names) => (block) => ({ ...block, headers: ["a", "1"], rows: names.map((name) => [name, "1"]) });
    const after = (...names) => written(bytes, rows(...names));
    const named = (...names) => [[["a", "1"], ...names.map((name) => [name, "1"])]];
    const tidy = (body) => body.replace(/<w:tcPr>.*?<\/w:tcPr>/g, "").replace(/ xml:space="preserve"/g, "");
    const inControl = (body) => [.../<w:sdtContent>(.*)<\/w:sdtContent>/s.exec(tidy(body))?.[1].matchAll(/<w:t>([a-z]+)</g) ?? []].map((m) => m[1]);
    for (const [names, held] of [[["b", "x", "c", "d"], ["b", "x", "c"]], [["b", "c", "x", "d"], ["b", "c"]], [["x", "b", "c", "d"], ["b", "c"]], [["c", "d"], ["c"]], [["d"], []]]) {
      const { body, blocks } = after(...names);
      assert.deepEqual([blocks, inControl(body)], [named(...names), held], names.join());
      assert.doesNotMatch(body, /<w:sdtContent\/>/);
    }
  });

  it("a column more or less in a table with a control around a cell", () => {
    const bytes = word(table(row(cell(p(r("a"))), control(cell(p(r("b")))))));
    const wider = written(bytes, (block) => ({ ...block, headers: ["a", "b", "c"] }));
    assert.deepEqual(wider.blocks, [[["a", "b", "c"]]]);
    assert.equal(wider.body.match(/<w:tc>/g).length, 3);
    assert.match(wider.body, /<\/w:sdt><w:tc>/);
    const narrower = written(bytes, (block) => ({ ...block, headers: ["a"] }));
    assert.deepEqual([narrower.blocks, /w:sdt/.test(narrower.body)], [[[["a"]]], false]);
  });

  it("a picture before the words stays before the new ones", () => {
    const mark = '<w:bookmarkStart w:id="1" w:name="top"/>';
    assert.equal(written(word(p(mark, r("Old"))), say("New")).body, p(mark, r("New")));
  });
});
