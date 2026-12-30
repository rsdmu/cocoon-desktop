// What was taken out of a Word text leaves the file: its notes, its comments, its pictures, and its words in the properties.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { load } from "./_dist.mjs";

const { openDocx } = await load("services/files/docxRead.js");
const { syncDocx } = await load("services/files/docxSync.js");

const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${OFFICE}" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"`;
const r = (text) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (...inside) => `<w:p>${inside.join("")}</w:p>`;
const note = (n) => `<w:r><w:footnoteReference w:id="${n}"/></w:r>`;
const comment = (n, text) => `<w:commentRangeStart w:id="${n}"/>${r(text)}<w:commentRangeEnd w:id="${n}"/><w:r><w:commentReference w:id="${n}"/></w:r>`;
const picture = (id) => `<w:r><w:drawing><wp:inline><a:blip r:embed="${id}"/></wp:inline></w:drawing></w:r>`;
const rels = (...links) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map(([id, type, target, mode]) => `<Relationship Id="${id}" Type="${type.includes("/") ? type : `${OFFICE}/${type}`}" Target="${target}"${mode ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;

const PARTS = {
  "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/>${["document", "footnotes", "comments", "header1"].map((name) => `<Override PartName="/word/${name}.xml" ContentType="application/xml"/>`).join("")}<Override PartName="/word/charts/chart1.xml" ContentType="application/xml"/></Types>`,
  "_rels/.rels": rels(["rId1", "officeDocument", "word/document.xml"], ["rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail", "docProps/thumbnail.jpeg"], ["rId3", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"], ["rId4", "extended-properties", "/docProps/app.xml"]),
  "docProps/thumbnail.jpeg": "small picture",
  "docProps/core.xml": '<cp:coreProperties xmlns:cp="c" xmlns:dc="d"><dc:title>The move &amp; the sale</dc:title><dc:creator>Ana</dc:creator></cp:coreProperties>',
  "docProps/app.xml": '<Properties xmlns:vt="v"><Pages>2</Pages><HeadingPairs><vt:vector/></HeadingPairs><TitlesOfParts><vt:vector><vt:lpstr>Secret heading</vt:lpstr></vt:vector></TitlesOfParts></Properties>',
  "word/document.xml": `<w:document ${NS}><w:body>${[
    p(r("The move &amp; the sale")), p(r("We move in May."), note(1)), p(r("Secret price."), note(2)), p(comment(0, "Secret name"), comment(1, " again")), p(comment(2, "Open question")),
    p(r("Plan: "), picture("rId10"), picture("rId11")), p(r("Chart: "), '<w:r><w:drawing><c:chart r:id="rId12"/></w:drawing></w:r>'), p(r("Seal: "), picture("rId10")), p(r("See "), `<w:hyperlink r:id="rId13">${r("the file")}</w:hyperlink>`),
  ].join("")}<w:sectPr><w:headerReference r:id="rId14"/></w:sectPr></w:body></w:document>`,
  "word/_rels/document.xml.rels": rels(["rId1", "footnotes", "footnotes.xml"], ["rId2", "comments", "comments.xml"], ["rId3", "http://schemas.microsoft.com/office/2011/relationships/commentsExtended", "commentsExtended.xml"], ["rId4", "http://schemas.microsoft.com/office/2016/09/relationships/commentsIds", "commentsIds.xml"], ["rId5", "http://schemas.microsoft.com/office/2018/08/relationships/commentsExtensible", "commentsExtensible.xml"],
    ["rId10", "image", "media/seal.png"], ["rId11", "image", "media/plan.png"], ["rId12", "chart", "charts/chart1.xml"], ["rId13", "hyperlink", "https://example.org/secret", true], ["rId14", "header", "header1.xml"]),
  "word/footnotes.xml": `<w:footnotes ${NS}><w:footnote w:type="separator" w:id="-1"><w:p/></w:footnote><w:footnote w:id="1">${p(r("In the morning."))}</w:footnote><w:footnote w:id="2">${p(r("Secret: 410,000."), `<w:hyperlink r:id="rId1">${r("offer")}</w:hyperlink>`)}</w:footnote></w:footnotes>`,
  "word/_rels/footnotes.xml.rels": rels(["rId1", "hyperlink", "https://example.org/offer", true]),
  "word/comments.xml": `<w:comments ${NS}>${["Secret: is it Paul?", "Secret: yes.", "Which day?"].map((text, i) => `<w:comment w:id="${i}" w:author="Bo"><w:p w14:paraId="0000000${i}">${r(text)}</w:p></w:comment>`).join("")}</w:comments>`,
  "word/commentsExtended.xml": `<w15:commentsEx xmlns:w15="x"><w15:commentEx w15:paraId="00000000" w15:done="0"/><w15:commentEx w15:paraId="00000001" w15:paraIdParent="00000000" w15:done="0"/><w15:commentEx w15:paraId="00000002" w15:done="0"/></w15:commentsEx>`,
  "word/commentsIds.xml": `<w16cid:commentsIds xmlns:w16cid="x"><w16cid:commentId w16cid:paraId="00000000" w16cid:durableId="AAAA0000"/><w16cid:commentId w16cid:paraId="00000002" w16cid:durableId="AAAA0002"/></w16cid:commentsIds>`,
  "word/commentsExtensible.xml": `<w16cex:commentsExtensible xmlns:w16cex="x"><w16cex:commentExtensible w16cex:durableId="AAAA0000"/><w16cex:commentExtensible w16cex:durableId="AAAA0002"/></w16cex:commentsExtensible>`,
  "word/header1.xml": `<w:hdr ${NS}>${p(picture("rId1"))}</w:hdr>`,
  "word/_rels/header1.xml.rels": rels(["rId1", "image", "media/logo.png"]),
  "word/media/seal.png": "seal", "word/media/plan.png": "plan", "word/media/logo.png": "logo",
  "word/charts/chart1.xml": "<c:chart/>", "word/charts/_rels/chart1.xml.rels": rels(["rId1", "package", "../embeddings/book1.xlsx"]), "word/embeddings/book1.xlsx": "Secret figures",
  "customXml/item1.xml": "<left/>",
};
const file = (parts = {}) => Buffer.from(zipSync(Object.fromEntries(Object.entries({ ...PARTS, ...parts }).map(([name, text]) => [name, strToU8(text)]))));
const save = (change, bytes = file(), marked = false) => Object.fromEntries(Object.entries(unzipSync(syncDocx(bytes, "k", change(structuredClone(openDocx(bytes, "k").content.blocks)), () => null, { marked }).bytes)).map(([name, part]) => [name, strFromU8(part)]));
const words = (block) => (block.runs ?? []).map(({ text }) => text).join("");
const without = (...starts) => (blocks) => blocks.filter((block) => !starts.some((start) => words(block).startsWith(start)));
const holding = (parts, word) => Object.keys(parts).filter((name) => parts[name].includes(word));

describe("what was taken out of a Word text", () => {
  it("leaves with its notes, their links, its comments and the answers to them", () => {
    const parts = save(without("Secret"));
    assert.deepEqual(holding(parts, "Secret").filter((name) => !name.includes("embeddings")), []);
    assert.deepEqual([holding(parts, "example.org/offer"), holding(parts, "0000000 0"), holding(parts, "AAAA0000"), holding(parts, 'paraId="00000001"')], [[], [], [], []]);
    // The others stay, with the lines that Word needs.
    assert.match(parts["word/footnotes.xml"], /w:id="-1".*In the morning/);
    assert.match(parts["word/comments.xml"], /Which day\?/);
    for (const name of ["commentsExtended", "commentsIds"]) assert.match(parts[`word/${name}.xml`], /paraId="00000002"/);
    assert.match(parts["word/commentsExtensible.xml"], /AAAA0002/);
  });
  it("leaves with its pictures and the figures of its chart, unless another place shows them", () => {
    const gone = save((blocks) => blocks.filter((block) => block.type !== "image" && !/^(Plan|Chart)/.test(words(block))));
    const all = save(without("Plan", "Chart"));
    for (const parts of [gone, all]) assert.deepEqual([parts["word/charts/chart1.xml"], parts["word/charts/_rels/chart1.xml.rels"], parts["word/embeddings/book1.xlsx"], holding(parts, "chart1")], [undefined, undefined, undefined, []]);
    assert.equal(gone["word/media/plan.png"], undefined);
    assert.deepEqual([gone["word/media/logo.png"], all["word/media/seal.png"], gone["customXml/item1.xml"]], ["logo", "seal", "<left/>"]);
    assert.deepEqual(holding(save(without("See")), "example.org/secret"), []);
  });
  it("leaves the properties of the file, and its title follows its first line", () => {
    const renamed = save((blocks) => blocks.map((block, i) => (i ? block : { ...block, runs: [{ text: "The move < June" }] })));
    assert.match(renamed["docProps/core.xml"], /<dc:title>The move &lt; June<\/dc:title><dc:creator>Ana/);
    assert.deepEqual([holding(renamed, "Secret heading"), renamed["docProps/thumbnail.jpeg"], holding(renamed, "thumbnail")], [[], undefined, []]);
    assert.match(renamed["docProps/app.xml"], /<Pages>2<\/Pages>/);
    assert.match(save(without("The move"))["docProps/core.xml"], /<dc:title\/>/);
    assert.match(save(without("Secret"))["docProps/core.xml"], /The move &amp; the sale/);
  });
  it("stays with its changes marked, and a file that nobody changed keeps all it had", () => {
    assert.equal(holding(save(without("Secret"), file(), true), "Secret: 410,000.").length, 1);
    assert.deepEqual(save((blocks) => blocks), Object.fromEntries(Object.entries(PARTS)));
  });
  it("does not stop the save when a part beside the text cannot be read", () => {
    const parts = save(without("Secret"), file({ "word/comments.xml": "<w:comments", "docProps/app.xml": "<!DOCTYPE x><a/>" }));
    assert.deepEqual([parts["word/comments.xml"], parts["docProps/app.xml"], holding(parts, "410,000")], ["<w:comments", "<!DOCTYPE x><a/>", []]);
  });
});
