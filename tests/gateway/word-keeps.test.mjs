// What stands among the words of a Word file goes with them: notes, links, comments, fields, pictures.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { load } from "./_dist.mjs";

const { openDocx } = await load("services/files/docxRead.js");
const { syncDocx } = await load("services/files/docxSync.js");
const { warn } = await load("services/files/words.js");

const r = (text, look = "") => `<w:r>${look}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const p = (...inside) => `<w:p>${inside.join("")}</w:p>`;
const note = (n) => `<w:r><w:footnoteReference w:id="${n}"/></w:r>`;
const link = (text, id = "rId7") => `<w:hyperlink r:id="${id}">${r(text)}</w:hyperlink>`;
const mark = (type) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
const picture = '<w:r><w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/></wp:inline></w:drawing></w:r>';
const cell = (...inside) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${inside.join("")}</w:tc>`;
const table = (...rows) => `<w:tbl><w:tblPr/>${rows.map((cells) => `<w:tr>${cells.join("")}</w:tr>`).join("")}</w:tbl>`;

const word = (...body) => Buffer.from(zipSync(Object.fromEntries(Object.entries({
  "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  "word/document.xml": `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr/></w:body></w:document>`,
}).map(([name, text]) => [name, strToU8(text)]))));

const textOf = (block) => block.runs.map((one) => one.text).join("");
const say = (block, text, id = block.id) => ({ ...block, id, runs: [{ text }] });
const saved = (bytes, change) => {
  const { bytes: made, warnings } = syncDocx(bytes, "k", change(structuredClone(openDocx(bytes, "k").content.blocks)), () => null);
  return { body: /<w:body>(.*)<w:sectPr\/>/s.exec(strFromU8(unzipSync(made)["word/document.xml"]))[1], warnings };
};
/** The same pieces in the same order, whatever the runs they are cut into. */
const same = (now, wanted) => {
  const flat = (body) => body.replace(/<\/?w:r>/g, "").replaceAll('</w:t><w:t xml:space="preserve">', "");
  assert.equal(flat(now), flat(wanted));
};
/** Backspace at the start of a paragraph, as the page sends it. */
const join = (at) => (blocks) => blocks.toSpliced(at, 2, { ...blocks[at], runs: [...blocks[at].runs, ...blocks[at + 1].runs] });
/** Enter before these words. */
const enter = (at, words) => (blocks) => {
  const text = textOf(blocks[at]);
  const place = text.indexOf(words);
  return blocks.toSpliced(at, 1, say(blocks[at], text.slice(0, place)), say(blocks[at], text.slice(place), "new"));
};

const last = p(r("Nobody touches "), '<w:proofErr w:type="spellStart"/>', r("this"), " ", note(9), r(" line."));
const second = [r("The audit"), note(1), r(" follows "), link("the terms"), r(" of May.")];

describe("the words of a Word file that go to another paragraph", () => {
  it("words typed after a date or a page number stand after it, or Word would erase them with its next count", () => {
    const field = (text) => [mark("begin"), "<w:r><w:instrText>PAGE</w:instrText></w:r>", mark("separate"), r(text), mark("end")];
    const type = (bytes, text) => saved(bytes, ([block]) => [say(block, text)]).body;
    const last = word(p(r("Page "), ...field("3")));
    same(type(last, "Page 3 of our report"), p(r("Page "), ...field("3"), r(" of our report")));
    const middle = word(p(r("Page "), ...field("3"), r(" of 9")));
    same(type(middle, "Page 3 and more of 9"), p(r("Page "), ...field("3"), r(" and more of 9")));
    // Typed before it, and one letter after: nothing goes in.
    same(type(last, "See page 3"), p(r("See page "), ...field("3")));
    same(type(last, "Page 3."), p(r("Page "), ...field("3"), r(".")));
    // A note after the field stays there.
    const noted = word(p(...field("3"), note(1)));
    same(type(noted, "3 pages"), p(...field("3"), note(1), r(" pages")));
  });

  it("Backspace: two paragraphs in one keep the note and the link of the second", () => {
    const { body, warnings } = saved(word(p(r("It begins here. ")), p(...second), last), join(0));
    same(body, p(r("It begins here. "), ...second) + last);
    assert.ok(body.endsWith(last), "word for word");
    assert.deepEqual(warnings, []);
  });

  it("the same when the joined text keeps the second paragraph, or changed since", () => {
    const bytes = word(p(...second), p(r("It ends here.")), last);
    const { body } = saved(bytes, ([a, b, c]) => [say(b, `${textOf(b)} ${textOf(a)}`), c]);
    same(body, p(r("It ends here. The audit"), note(1), r(" follows "), link("the terms"), r(" of May.")) + last);
    const changed = saved(bytes, ([a, b, c]) => [say(a, "The audit follows the terms of June. It ends here."), c]);
    same(changed.body, p(r("The audit"), note(1), r(" follows "), link("the terms"), r(" of June. It ends here.")) + last);
  });

  it("Enter: the note and the link of the second half go down with it", () => {
    const { body, warnings } = saved(word(p(r("It begins here"), note(4), r(". "), ...second), last), enter(0, "The audit"));
    same(body, p(r("It begins here"), note(4), r(". ")) + p(...second) + last);
    assert.ok(body.endsWith(last), "word for word");
    assert.deepEqual(warnings, []);
  });

  it("Enter in a link gives two links to the same address; a field stays whole, and so does a control", () => {
    same(saved(word(p(r("See "), link("the long terms"), r("."))), enter(0, "long")).body, p(r("See "), link("the ")) + p(link("long terms"), r(".")));
    const field = [mark("begin"), "<w:r><w:instrText> REF a </w:instrText></w:r>", mark("separate")];
    same(saved(word(p(r("See "), ...field, r("page two"), mark("end"), r("."))), enter(0, "two")).body, p(r("See "), ...field, r("page "), mark("end")) + p(r("two.")));
    const turned = saved(word(p(r("One. ")), p(r("See "), ...field, r("page two"), mark("end"), r(" of it all here."))), ([a]) => [say(a, "One. two of it all here. See page")]).body;
    same(turned, p(r("One. two of it all here. See "), ...field, r("page"), mark("end")));
    const control = (text) => `<w:sdt><w:sdtPr><w:id w:val="5"/></w:sdtPr><w:sdtContent>${r(text)}</w:sdtContent></w:sdt>`;
    same(saved(word(p(control("Ana Roy"))), enter(0, "Roy")).body, p(control("Ana ")) + p(r("Roy")));
  });

  it("a comment, a bookmark and a picture go with a sentence put in another paragraph", () => {
    const sentence = ['<w:bookmarkStart w:id="1" w:name="a"/>', r("The plan"), '<w:bookmarkEnd w:id="1"/>', r(" of the "), '<w:commentRangeStart w:id="2"/>', r("north road"), '<w:commentRangeEnd w:id="2"/><w:r><w:commentReference w:id="2"/></w:r>', picture, r(" is ready.")];
    const { body } = saved(word(p(r("One. "), ...sentence), p(r("Two.")), p(r("Three. "))), ([a, b, c]) => [say(a, "One. "), b, say(c, "Three. The plan of the north road is ready.")]);
    same(body, p(r("One. ")) + p(r("Two.")) + p(r("Three. "), ...sentence));
  });

  it("words typed after a note leave it on its word", () => {
    same(saved(word(p(r("The audit"), note(1))), ([a]) => [say(a, "The audit of May")]).body, p(r("The audit"), note(1), r(" of May")));
  });

  it("a note whose words were deleted goes; a copy of the words takes nothing from those that stay", () => {
    same(saved(word(p(r("One. ")), p(...second), last), ([a, , c]) => [say(a, "One. And more."), c]).body, p(r("One. And more.")) + last);
    const { body } = saved(word(p(...second), last), ([a, b]) => [say(a, "The audit follows the terms of June."), b, say(a, "The audit follows the terms of May.", "copy")]);
    same(body, p(...second).replace("May", "June") + last + p(r("The audit follows the terms of May.")));
  });

  it("a sentence that moves inside its own paragraph takes its note and its link with it", () => {
    const { body, warnings } = saved(word(p(...second, r(" It rains"), note(2), r(".")), last), ([a, b]) => [say(a, " It rains.The audit follows the terms of May."), b]);
    same(body, p(r(" It rains"), note(2), r("."), ...second) + last);
    assert.deepEqual(warnings, []);
    same(saved(word(p(r("Ana"), note(1), r(" and "), link("Bo"), r("."))), ([a]) => [say(a, "Bo and Ana.")]).body, p(link("Bo"), r(" and Ana"), note(1), r(".")));
  });

  it("a comment stays around its words when they are turned, in a paragraph or by whole paragraphs", () => {
    const [start, end] = ['<w:commentRangeStart w:id="2"/>', '<w:commentRangeEnd w:id="2"/><w:r><w:commentReference w:id="2"/></w:r>'];
    const turned = saved(word(p(r("See "), start, r("north road"), end, r(" now."))), ([a]) => [say(a, "See road north now.")]).body;
    assert.match(turned, /See .*RangeStart.*road.*north.*RangeEnd.* now\./);
    const whole = saved(word(p(start, r("One.")), p(r("Two."), end), last), ([a, b, c]) => [b, a, c]).body;
    assert.match(whole, /RangeStart.*RangeEnd.*/);
    assert.equal(whole.match(/commentR/g).length, 3);
  });

  it("a note stays on its word when the one typed after it ends with the same letter", () => {
    same(saved(word(p(r("The first audit"), note(1))), ([a]) => [say(a, "The second audit report")]).body, p(r("The second audit"), note(1), r(" report")));
  });

  it("says it, in both languages, when too few words tell where a link went", () => {
    const { warnings } = saved(word(p(r("The report of the year is long, see "), link("our terms"), r(" for the rest of it.")), p(r("Two.")), p(r("Three."))), ([, b, c]) => [b, say(c, "Three, by our terms.")]);
    assert.deepEqual(warnings, [warn.unsurePlace]);
    assert.ok(warn.unsurePlace.en && warn.unsurePlace.fr);
  });
});

describe("the cells of a Word table that hold more than words", () => {
  const put = (text) => ([block]) => [{ ...block, rows: [[text, ...block.rows[0].slice(1)], ...block.rows.slice(1)] }];
  const head = [cell(p(r("Name"))), cell(p(r("Town")))];
  const form = (...inside) => table(head, [cell(...inside), cell(p(r("Laval")))]);

  it("a signature stays under the words that change, grow, shrink or go", () => {
    const signature = p(picture);
    const bytes = word(form(p(r("Ana Roy")), p(r("Director")), signature));
    const now = (text) => saved(bytes, put(text)).body;
    same(now("Bo Lee\nDirector"), form(p(r("Bo Lee")), p(r("Director")), signature));
    same(now("Ana Roy"), form(p(r("Ana Roy")), signature));
    same(now("Ana Roy\nDirector\nMontréal"), form(p(r("Ana Roy")), p(r("Director")), p(r("Montréal")), signature));
    same(now(""), form("<w:p/>", signature));
  });

  it("a logo above the words stays above, and lines put in one keep their note", () => {
    const bytes = word(form(p(picture), p(r("Ana Roy")), p(r("Director"), note(1), r(" since May"))));
    same(saved(bytes, put("Ana Roy, Director since May")).body, form(p(picture), p(r("Ana Roy, Director"), note(1), r(" since May"))));
  });

  it("a new row does not repeat the picture, the note or the link of the one above", () => {
    const bytes = word(form(p(link("Ana Roy"), note(1)), p(picture)));
    const { body } = saved(bytes, ([block]) => [{ ...block, rows: [...block.rows, ["Bo Lee", "Québec"]] }]);
    same(body, table(head, [cell(p(link("Ana Roy"), note(1)), p(picture)), cell(p(r("Laval")))], [cell(p(r("Bo Lee"))), cell(p(r("Québec")))]));
  });

  it("a row that changed is found again beside one that was added or taken away", () => {
    const row = (name, n, ...more) => [cell(p(link(name, `rId${n}`), r(" signs"), note(n)), ...more), cell(p(r("Yes")))];
    const bytes = word(table(head, row("Ana", 1, p(picture)), row("Bo", 2), row("Cy", 3, p(picture))));
    const { body, warnings } = saved(bytes, ([block]) => [{ ...block, rows: [block.rows[0], ["Dan", "Yes"], ["Bo signs today", "Yes"], block.rows[2]] }]);
    const changed = [cell(p(link("Bo", "rId2"), r(" signs"), note(2), r(" today"))), cell(p(r("Yes")))];
    same(body, table(head, row("Ana", 1, p(picture)), [cell(p(r("Dan"))), cell(p(r("Yes")))], changed, row("Cy", 3, p(picture))));
    assert.deepEqual(warnings, []);
    const less = saved(bytes, ([block]) => [{ ...block, rows: [["Bo signs today", "Yes"], block.rows[2]] }]);
    same(less.body, table(head, changed, row("Cy", 3, p(picture))));
  });

  it("says it when nothing tells which row took the place of another", () => {
    const bytes = word(table(head, [cell(p(r("Ana")), p(picture)), cell(p(r("Laval")))]));
    assert.deepEqual(saved(bytes, ([block]) => [{ ...block, rows: [["Bo", "Québec"], ["Cy", "Lévis"]] }]).warnings, [warn.unsurePlace]);
  });
});
