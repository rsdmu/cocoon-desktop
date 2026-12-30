import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { build } from "esbuild";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { applyDocOps } from "../../packages/shared/dist/index.js";
import { saying, setup } from "./_box.mjs";
import { load, repoRoot } from "./_dist.mjs";

const { createFiles } = await load("services/files/index.js");
const { createVault, GatewayError } = await import("@cocoon/gateway");
const { AdapterBridge } = await load("adapterBridge.js");
const { resolveRuntimePaths } = await load("runtimePaths.js");
const { LocalBackupManager } = await load("localBackup.js");
const { PermissionStore } = await load("permissions.js");

const { recalculate } = await import("@cocoon/shared");

const examples = path.join(repoRoot, "examples");
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const run = (text, more = {}) => ({ text, ...more });
const paragraph = (id, text, more = {}) => ({ id, type: "paragraph", runs: [run(text)], author: "user", ...more });
const code = (wanted) => (error) => error instanceof GatewayError && error.code === wanted && Boolean(error.words.en && error.words.fr);
const documentXml = (bytes) => strFromU8(unzipSync(bytes)["word/document.xml"]);

let python, root, out, files, printed, pdf, locale, permissions;
let letterhead = { name: "", signature: "" };

const docOf = (opened, more = {}) => ({
  id: "d1", title: opened.title, origin: "file", sourcePath: opened.sourcePath, savedPath: null, revision: 1, savedRevision: 0,
  content: structuredClone(opened.content), warnings: opened.warnings, createdAt: "", updatedAt: "", canUndo: false, canRedo: false, ...more,
});
const draft = (content, title = "Brouillon") => docOf({ title, content, warnings: [], sourcePath: null });
/** The images as the gateway hands them over. */
const those = (assets) => (id) => assets.find((a) => a.id === id) ?? null;
const saveCopy = async (doc, format, { images = those([]), ...more } = {}) => {
  const receipt = await files.save(doc, { format, mode: "copy", ...more }, null, images);
  return { receipt, again: await files.open(receipt.targetPath) };
};

before(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-files-")));
  const dataDir = path.join(root, "data");
  out = path.join(root, "Mes documents");
  fs.mkdirSync(out);
  pdf = true;
  locale = "en";
  const paths = resolveRuntimePaths(dataDir);
  python = paths.pythonBin;
  permissions = new PermissionStore(dataDir, [examples]);
  permissions.grantPath(out, "directory");
  const vault = createVault({ dir: path.join(dataDir, "vault"), keeper: { masterKey: () => Buffer.alloc(32, 7) } });
  files = createFiles({
    bridge: new AdapterBridge(paths),
    permissions,
    backups: new LocalBackupManager(dataDir, vault),
    settings: { get: () => ({ locale, keepHistoryDays: 90, letterhead }) },
    grants: {
      assert(file, mode) {
        try {
          return permissions.assertPathAllowed(file, mode);
        } catch {
          throw new GatewayError("not_allowed", { en: "Not allowed.", fr: "Non autorisé." });
        }
      },
      saveFolder: () => out,
    },
    host: {
      abilities: () => ({ nativePicker: false, pdf, reveal: false }),
      printPdf: async (html) => {
        printed = html;
        return Buffer.from("%PDF-1.7");
      },
    },
    vault,
    dataDir,
  });
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

const hasTesseract = spawnSync("tesseract", ["--version"]).status === 0;

describe("Word", () => {
  it("edits the original file and keeps the rest", async () => {
    const source = path.join(examples, "en/library-renovation-letter.docx");
    const opened = await files.open(source);
    assert.deepEqual(opened.content.blocks.map((b) => b.type), ["heading", "paragraph", "heading", "list_item", "list_item", "list_item", "table"]);
    assert.equal(opened.content.blocks[3].ordered, false);
    const doc = docOf(opened);
    const { blocks } = doc.content;
    blocks[1].runs = [run("Dear Residents, the « grande salle » will reopen on "), run("April 2", { bold: true }), run(".")];
    blocks[6].rows[1][2] = "April 2";
    blocks[6].rows.push(["Phase 3", "Fête d’été", "June 21"]);
    const [moved] = blocks.splice(5, 1);
    blocks.splice(3, 0, moved, { id: "b_new", type: "list_item", ordered: false, indent: 0, runs: [run("Nouveau point\nà deux lignes")], author: "cocoon" });
    blocks.push(paragraph("b_end", "Merci & à bientôt <3", { align: "right" }));
    const { receipt, again } = await saveCopy(doc, "docx");
    const bare = (list) => list.map(({ id, author, ...b }) => b);
    assert.deepEqual(bare(again.content.blocks), bare(blocks));
    const [was, is] = [unzipSync(fs.readFileSync(source)), unzipSync(fs.readFileSync(receipt.targetPath))];
    // The small picture of the first page and the list of headings show the old words: they go, and Word makes them again.
    const small = ["docProps/thumbnail.jpeg", "_rels/.rels", "docProps/app.xml"];
    for (const name of Object.keys(was)) if (name !== "word/document.xml" && !small.includes(name)) assert.deepEqual(is[name], was[name], name);
    assert.equal(is[small[0]], undefined);
    assert.match(Buffer.from(is[small[2]]).toString(), /<Application>Microsoft Macintosh Word<\/Application>/);
    assert.deepEqual(receipt.unsupportedWarnings, []);
  });

  it("an answer in one cell of a table changes this cell and no other", async () => {
    const source = path.join(examples, "en/library-renovation-letter.docx");
    const doc = docOf(await files.open(source));
    const { id, headers, rows } = doc.content.blocks[6];
    doc.content = applyDocOps(doc.content, [
      { op: "set_table_cells", blockId: id, cells: [{ row: 1, col: 2, text: "April 2\nat noon" }], beside: rows[0][0] },
      { op: "set_table_cells", blockId: id, cells: [{ row: 0, col: 1, text: "Work & rooms" }] },
    ]);
    const { receipt, again } = await saveCopy(doc, "docx");
    assert.deepEqual([again.content.blocks[6].headers, ...again.content.blocks[6].rows], [headers.with(1, "Work & rooms"), rows[0].with(2, "April 2\nat noon"), ...rows.slice(1)]);
    const cellsOf = (file) => documentXml(fs.readFileSync(file)).match(/<w:tc>.*?<\/w:tc>/gs);
    const [was, is] = [cellsOf(source), cellsOf(receipt.targetPath)];
    assert.deepEqual(is.flatMap((xml, i) => (xml === was[i] ? [] : [i])), [1, headers.length + 2]);
    const marked = await saveCopy(doc, "docx", { marked: true });
    assert.match(documentXml(fs.readFileSync(marked.receipt.targetPath)), /<w:ins [^>]*w:author="Cocoon"|<w:ins /);
  });

  it("an unchanged file keeps its document word for word", async () => {
    const source = path.join(examples, "fr/avis-bibliotheque.docx");
    const { bytes } = await files.render(docOf(await files.open(source)), "docx", { locale: "fr" });
    assert.equal(documentXml(bytes), documentXml(fs.readFileSync(source)));
  });

  it("marks real tracked changes against the source", async () => {
    const doc = docOf(await files.open(path.join(examples, "fr/avis-bibliotheque.docx")));
    doc.content.blocks[1].runs[0].text = doc.content.blocks[1].runs[0].text.replace("18 mars", "2 avril");
    doc.content.blocks[1].author = "cocoon";
    doc.content.blocks.push(paragraph("b1", "Une phrase « ajoutée »."));
    const { receipt, again } = await saveCopy(doc, "docx", { marked: true });
    const text = documentXml(fs.readFileSync(receipt.targetPath));
    assert.match(text, /<w:ins [^>]*w:author="Cocoon"/);
    assert.match(text, /<w:ins [^>]*w:author="Me"/);
    assert.doesNotMatch(text, /w:author="mark/);
    // Who signs the letters signs the changes too, before the organization.
    for (const [now, author] of [[{ name: "Atelier Nord", signature: "" }, "Atelier Nord"], [{ name: "Atelier Nord", signature: "Kind regards,\nAna Roy, Director" }, "Ana Roy"]]) {
      letterhead = now;
      const { bytes } = await files.render(doc, "docx", { marked: true, locale: "en" });
      assert.deepEqual([...new Set(documentXml(bytes).match(/w:author="[^"]*"/g))].sort(), [`w:author="${author}"`, 'w:author="Cocoon"'].sort());
    }
    letterhead = { name: "", signature: "" };
    assert.match(text, /<w:delText[^>]*>[^<]*(18|mars)/);
    assert.match(again.content.blocks[1].runs[0].text, /2 avril/);
    assert.equal(again.content.blocks.at(-1).runs[0].text, "Une phrase « ajoutée ».");
    assert.ok(again.warnings.some((w) => /tracked changes/.test(w.en)));
  });

  it("keeps fonts, links, pictures and bookmarks around a changed word", async () => {
    const zip = unzipSync(fs.readFileSync(path.join(examples, "en/library-renovation-letter.docx")));
    const png = fs.readFileSync(path.join(examples, "en/scanned-invoice.png"));
    const rels = "word/_rels/document.xml.rels";
    zip["word/media/image1.png"] = png;
    zip[rels] = strToU8(strFromU8(zip[rels]).replace("</Relationships>", '<Relationship Id="rIdP" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/><Relationship Id="rIdL" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org" TargetMode="External"/><Relationship Id="rIdF" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.org/far.png" TargetMode="External"/></Relationships>'));
    zip["[Content_Types].xml"] = strToU8(strFromU8(zip["[Content_Types].xml"]).replace("<Override", '<Default Extension="png" ContentType="image/png"/><Override'));
    const drawing = '<w:drawing><wp:inline><wp:extent cx="9525" cy="9525"/><wp:docPr id="1" name="p" descr="Une facture"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData><a:blip r:embed="rIdP"/></a:graphicData></a:graphic></wp:inline></w:drawing>';
    const linked = drawing.replace('r:embed="rIdP"', 'r:link="rIdF"');
    const extra = `<w:p><w:r>${linked}</w:r></w:p><w:p><w:bookmarkStart w:id="7" w:name="ici"/><w:r><w:rPr><w:rFonts w:ascii="Georgia"/><w:color w:val="AA0000"/></w:rPr><w:t xml:space="preserve">Voir </w:t></w:r><w:hyperlink r:id="rIdL"><w:r><w:t>le site</w:t></w:r></w:hyperlink><w:bookmarkEnd w:id="7"/><w:r><w:t xml:space="preserve"> demain.</w:t></w:r></w:p><w:p><w:r>${drawing}</w:r></w:p><w:p><w:ins w:id="1" w:author="X" w:date="2026-01-01T00:00:00Z"><w:r><w:t>gardé</w:t></w:r></w:ins><w:del w:id="2" w:author="X" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>retiré</w:delText></w:r></w:del></w:p>`;
    zip["word/document.xml"] = strToU8(strFromU8(zip["word/document.xml"]).replace("<w:sectPr", `${extra}<w:sectPr`));
    const opened = await files.openUpload("Lettre.docx", Buffer.from(zipSync(zip)));
    const [text, image, kept] = opened.content.blocks.slice(-3);
    assert.equal(text.runs[0].text, "Voir le site demain.");
    assert.equal(image.alt, "Une facture");
    assert.deepEqual(opened.assets.find((a) => a.id === image.assetId).bytes, png);
    assert.equal(kept.runs[0].text, "gardé");
    // A picture that is not in the file is said, never fetched, and its link stays.
    assert.ok(opened.warnings.some((w) => /only links to them/.test(w.en) && /que le lien/.test(w.fr)));
    const doc = docOf(opened);
    doc.content.blocks.at(-3).runs = [run("Voyez le site "), run("lundi", { italic: true }), run(".")];
    doc.content.blocks.push({ ...image, id: "b_copy" });
    const images = those(opened.assets);
    const { receipt, again } = await saveCopy(doc, "docx", { images });
    const xml = documentXml(fs.readFileSync(receipt.targetPath));
    assert.match(xml, /w:ascii="Georgia"\/><w:color w:val="AA0000"\/><\/w:rPr><w:t xml:space="preserve">Voyez /);
    assert.ok(xml.includes(linked));
    assert.match(xml, /<w:hyperlink r:id="rIdL"><w:r><w:t xml:space="preserve">le site<\/w:t><\/w:r><\/w:hyperlink><w:bookmarkEnd/);
    assert.equal(again.content.blocks.filter((b) => b.type === "image").length, 2);
    await files.render(doc, "pdf", { locale: "fr", images });
    assert.match(printed, /<img alt="Une facture" src="data:image\/png;base64,/);
    // Another picture put in the place of the first one.
    const other = Buffer.concat([png, Buffer.from("another")]);
    Object.assign(doc.content.blocks.at(-3), { assetId: "up_other" });
    const swapped = await saveCopy(doc, "docx", { images: those([...opened.assets, { id: "up_other", mime: "image/png", bytes: other }]) });
    assert.deepEqual(swapped.again.content.blocks.flatMap((b) => (b.type === "image" ? [swapped.again.assets.find((a) => a.id === b.assetId).bytes] : [])), [other, png]);
  });

  it("puts each format of the web in a new Word file, with its proportions, and prints it", async () => {
    // Twelve dots by six.
    const formats = [
      ["png", "image/png", "iVBORw0KGgoAAAANSUhEUgAAAAwAAAAGCAIAAAB4jOjWAAAAFUlEQVR4nGM8IafBQAgwEVQxSBUBAO66ARoS1N+YAAAAAElFTkSuQmCC"],
      ["jpeg", "image/jpeg", "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAFA3PEY8MlBGQUZaVVBfeMiCeG5uePWvuZHI////////////////////////////////////////////////////2wBDAVVaWnhpeOuCguv/////////////////////////////////////////////////////////////////////////wAARCAAGAAwDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgT/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCQAqH/2Q=="],
      ["gif", "image/gif", "R0lGODdhDAAGAIEAAMgeKAAAAAAAAAAAACwAAAAADAAGAAAIEAABCBxIsKDBgwgTKlxoMCAAOw=="],
      ["webp", "image/webp", "UklGRi4AAABXRUJQVlA4ICIAAABwAQCdASoMAAYADMDOJaACdAFAAAD+2iYLtH4u7EcZJAAA"],
      ["webp lossless", "image/webp", "UklGRh4AAABXRUJQVlA4TBEAAAAvC0ABAAdQjyIXpf+BiOh/AAA="],
      ["webp extended", "image/webp", "UklGRmgAAABXRUJQVlA4WAoAAAAYAAAACwAABQAAQUxQSAoAAAABB1C8iAhERP8DVlA4ICIAAABwAQCdASoMAAYADMDOJaACdAFAAAD+2iYLtH4u7EcZJAAARVhJRg4AAABJSSoACAAAAAAAAAAAAA=="],
    ];
    for (const [name, mime, base64] of formats) {
      const bytes = Buffer.from(base64, "base64");
      const images = those([{ id: "up_1", mime, bytes }]);
      const doc = draft({ kind: "text", blocks: [paragraph("b1", "Avant"), { id: "b2", type: "image", assetId: "up_1", alt: "Un carton", author: "user" }] });
      const { receipt, again } = await saveCopy(doc, "docx", { images });
      const xml = documentXml(fs.readFileSync(receipt.targetPath));
      assert.match(xml, new RegExp(`<wp:extent cx="${12 * 9525}" cy="${6 * 9525}"/>`), name);
      const [found] = again.assets;
      assert.deepEqual([found.mime, found.bytes], [mime, bytes], name);
      assert.equal(/WebP/.test(receipt.unsupportedWarnings.join(" ")), mime === "image/webp", name);
      await files.render(doc, "pdf", { locale: "fr", images });
      assert.ok(printed.includes(`src="data:${mime};base64,${base64}"`), name);
    }
  });

  it("says that a picture is missing, in Word and in a text file", async () => {
    const doc = draft({ kind: "text", blocks: [paragraph("b1", "Avant"), { id: "b2", type: "image", assetId: "up_1", alt: "La porte bleue", author: "user" }] });
    for (const format of ["docx", "txt", "md"]) {
      const { receipt, again } = await saveCopy(doc, format);
      assert.match(receipt.unsupportedWarnings.join(" "), /picture could not be added/, format);
      const { warnings } = await files.render(doc, format, { locale: "fr", images: () => null });
      assert.deepEqual(warnings.map((one) => one.en), receipt.unsupportedWarnings, format);
      assert.match(again.content.blocks.at(-1).runs[0].text, /La porte bleue/, format);
    }
  });

  it("writes a draft with every kind of block", async () => {
    const blocks = [
      { id: "b1", type: "heading", level: 1, runs: [run("Compte rendu")], author: "cocoon" },
      paragraph("b2", "Texte centré", { align: "center" }),
      { id: "b3", type: "quote", runs: [run("« Une citation »")], author: "cocoon" },
      { id: "b4", type: "list_item", ordered: true, indent: 0, runs: [run("un")], author: "cocoon" },
      { id: "b5", type: "list_item", ordered: true, indent: 1, runs: [run("deux")], author: "cocoon" },
      { id: "b6", type: "list_item", ordered: false, indent: 0, runs: [run("point")], author: "cocoon" },
      { id: "b7", type: "table", headers: ["A", "B"], rows: [["1", "é"]], author: "cocoon" },
      { id: "b8", type: "heading", level: 3, runs: [run("Fin")], author: "cocoon" },
    ];
    const { again } = await saveCopy(draft({ kind: "text", blocks }), "docx");
    const bare = (list) => list.map(({ id, author, ...b }) => b);
    assert.deepEqual(bare(again.content.blocks), bare(blocks));
  });
});

describe("Excel and CSV", () => {
  for (const name of ["en/quarterly-budget.xlsx", "fr/budget-trimestriel.xlsx"]) {
    it(`round trip of ${name}`, async () => {
      const opened = await files.open(path.join(examples, name));
      const doc = docOf(opened);
      const [sheet] = doc.content.sheets;
      sheet.rows[1][1] = { value: 20000.5, format: "currency", bold: true };
      sheet.name = "Budget révisé";
      sheet.charts.push({ id: "c9", type: "line", title: "Écarts", labelsRange: "A1:A4", valuesRanges: ["D1:D4"] });
      doc.content.sheets.push({ id: "n1", name: "Notes", rows: [[{ value: "« été »" }, { value: 0.125, format: "percent" }, { value: null, formula: "=SUM(1,2)" }, { value: "2026-03-18", format: "date" }]], charts: [] });
      const { again } = await saveCopy(doc, "xlsx");
      const [first, second] = again.content.sheets;
      assert.equal(first.name, "Budget révisé");
      assert.deepEqual(first.rows[1][1], { value: 20000.5, format: "currency", bold: true });
      assert.equal(first.rows[1][3].formula, "=C2-B2");
      assert.equal(first.rows.at(-1)[1].formula, opened.content.sheets[0].rows.at(-1)[1].formula);
      assert.deepEqual(first.rows.map((r) => r[0].value), opened.content.sheets[0].rows.map((r) => r[0].value));
      const bare = (charts) => charts.map(({ id, ...c }) => c);
      assert.deepEqual(bare(first.charts), bare(sheet.charts));
      assert.deepEqual(second.rows[0].map(({ value, formula, format }) => [value ?? formula, format]), [["« été »", undefined], [0.125, "percent"], [second.rows[0][2].value ?? "=SUM(1,2)", undefined], ["2026-03-18", "date"]]);
      assert.equal(second.rows[0][2].formula, "=SUM(1,2)");
    });
  }

  it("a colour behind a cell is saved and read back, and the other colours of a file stay", async () => {
    const script = "import openpyxl,sys\nfrom openpyxl.styles import PatternFill as P\nb=openpyxl.Workbook(); s=b.active\nfor r,c in enumerate(['FFFF0000','FFFFFF00','FF92D050','FFFFC000','FF4472C4','FFD9D9D9','FF000000'], 1): s.cell(r,1).value=r; s.cell(r,1).fill=P('solid', fgColor=c)\ns['A8']=8\nb.save(sys.argv[1])";
    const file = path.join(out, "Couleurs.xlsx");
    assert.equal(spawnSync(python, ["-c", script, file]).status, 0);
    const doc = docOf(await files.open(file));
    const rows = doc.content.sheets[0].rows;
    assert.deepEqual(rows.map((r) => r[0].fill), ["red", "yellow", "green", undefined, undefined, undefined, undefined, undefined]);
    delete rows[0][0].fill;
    rows[1][0].fill = "green";
    rows[7] = [{ value: 8, fill: "red" }, { value: null, fill: "yellow" }, { value: 9 }];
    const { receipt, again } = await saveCopy(doc, "xlsx");
    assert.deepEqual(again.content.sheets[0].rows.map((r) => r.map((c) => c?.fill ?? null)), [[null], ["green"], ["green"], [null], [null], [null], [null], ["red", "yellow", null]]);
    const shades = spawnSync(python, ["-c", "import openpyxl,sys\ns=openpyxl.load_workbook(sys.argv[1]).active\nprint(*[s.cell(r,1).fill.fgColor.rgb if s.cell(r,1).fill.fill_type else '-' for r in range(1,9)])", receipt.targetPath], { encoding: "utf8" });
    assert.equal(shades.stdout.trim(), "- FFC6EFCE FF92D050 FFFFC000 FF4472C4 FFD9D9D9 FF000000 FFFFC7CE");
  });

  it("typing in a coloured cell, or emptying it, keeps its colour in the saved file", async () => {
    const built = await build({ entryPoints: [path.join(repoRoot, "packages/desktop/src/renderer/app/canvas/sheet/edits.ts")], bundle: true, format: "esm", platform: "node", write: false });
    const { typed } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString("base64")}`);
    const script = "import openpyxl,sys\nfrom openpyxl.styles import PatternFill as P\nb=openpyxl.Workbook(); s=b.active\nfor r in range(1,5): s.cell(r,1).value=r; s.cell(r,1).fill=P('solid', fgColor='FFFF0000')\nb.save(sys.argv[1])";
    const file = path.join(out, "Rouge.xlsx");
    assert.equal(spawnSync(python, ["-c", script, file]).status, 0);
    const doc = docOf(await files.open(file));
    const { rows } = doc.content.sheets[0];
    rows[0][0] = typed(rows[0][0], "10", "en");
    rows[1][0] = typed(rows[1][0], "", "en");
    rows[3][0] = null;
    const { receipt } = await saveCopy(doc, "xlsx");
    const saved = spawnSync(python, ["-c", "import openpyxl,sys\ns=openpyxl.load_workbook(sys.argv[1]).active\nprint(*[(s.cell(r,1).value, s.cell(r,1).fill.fgColor.rgb if s.cell(r,1).fill.fill_type else '-') for r in range(1,5)])", receipt.targetPath], { encoding: "utf8" });
    assert.equal(saved.stdout.trim(), "(10, 'FFFF0000') (None, 'FFFF0000') (3, 'FFFF0000') (None, '-')", "a cell taken away takes its colour with it");
  });

  it("a colour behind nothing is not part of the sheet, and stays in the file", async () => {
    const script = "import openpyxl,sys\nfrom openpyxl.styles import PatternFill as P\nb=openpyxl.Workbook(); s=b.active\nfor r in range(1,401):\n  for c in range(1,9): s.cell(r,c).fill=P('solid', fgColor='FFFFFF00')\ns['A1']='Word'; s['B3']=2\nb.save(sys.argv[1])";
    const file = path.join(out, "Jaune.xlsx");
    assert.equal(spawnSync(python, ["-c", script, file]).status, 0);
    const doc = docOf(await files.open(file));
    assert.deepEqual(doc.content.sheets[0].rows.map((r) => r.map((c) => [c?.value ?? null, c?.fill])), [[["Word", "yellow"], [null, "yellow"]], [[null, "yellow"], [null, "yellow"]], [[null, "yellow"], [2, "yellow"]]]);
    doc.content.sheets[0].rows[0][0].value = "Words";
    const { receipt } = await saveCopy(doc, "xlsx");
    const left = spawnSync(python, ["-c", "import openpyxl,sys\ns=openpyxl.load_workbook(sys.argv[1]).active\nprint(s['A1'].value, sum(c.fill.fgColor.rgb=='FFFFFF00' for r in s.iter_rows() for c in r))", receipt.targetPath], { encoding: "utf8" });
    assert.equal(left.stdout.trim(), "Words 3200");
  });

  it("a row put in on the page takes the merged cells and the note below it along, and a covered cell keeps its words", async () => {
    const file = path.join(out, "Suivi.xlsx");
    const made = `import sys,openpyxl
from openpyxl.comments import Comment
wb=openpyxl.Workbook(); ws=wb.active
for r in [["Item","Cost"],["Rent",900],["Part two",None],["Ink",45],["Total","=SUM(B2:B4)"]]: ws.append(r)
ws.merge_cells("A3:B3"); ws["A4"].comment=Comment("black","Ana"); wb.save(sys.argv[1])`;
    assert.equal(spawnSync(python, ["-c", made, file]).status, 0);
    const look = (saved) => spawnSync(python, ["-c", "import sys,openpyxl;ws=openpyxl.load_workbook(sys.argv[1]).active;print([str(m) for m in ws.merged_cells.ranges],[c.coordinate for r in ws.iter_rows() for c in r if c.comment],ws['B6'].value)", saved], { encoding: "utf8" }).stdout.trim();
    const doc = docOf(await files.open(file));
    const sheetId = doc.content.sheets[0].id;
    doc.content = applyDocOps(doc.content, [{ op: "insert_rows", sheetId, at: 1, count: 1 }]);
    const moved = await saveCopy(doc, "xlsx");
    assert.equal(look(moved.receipt.targetPath), "['A4:B4'] ['A5'] =SUM(B3:B5)");
    assert.deepEqual(moved.receipt.unsupportedWarnings, []);
    doc.content = applyDocOps(doc.content, [{ op: "set_cells", sheetId, cells: [{ row: 3, col: 1, cell: { value: 12 } }] }]);
    const typed = await saveCopy(doc, "xlsx");
    assert.equal(typed.again.content.sheets[0].rows[3][1].value, 12);
    assert.equal(typed.receipt.unsupportedWarnings.length, 1);
    assert.match(typed.receipt.unsupportedWarnings[0], /merged cells were separated|cellules fusionnées ont été séparées/);
  });

  it("the newer functions work in Excel too, and words that look like them stay", async () => {
    const rows = [[{ value: 3 }], [{ value: null, formula: '=IFS(A1>2,"IFS(x)",TRUE,"no")' }], [{ value: null, formula: "=MAXIFS(A1:A1,A1:A1,3)" }], [{ value: null, formula: "=SUMIFS(A1:A1,A1:A1,3)" }], [{ value: null, formula: "=IFNA(XLOOKUP(3,A1:A1,A1:A1),DAYS(A1,A1))" }]];
    const { receipt, again } = await saveCopy(draft({ kind: "sheet", sheets: [{ id: "n", name: "A", rows, charts: [] }] }), "xlsx");
    const xml = strFromU8(unzipSync(fs.readFileSync(receipt.targetPath))["xl/worksheets/sheet1.xml"]).replace(/&gt;/g, ">");
    assert.deepEqual([...xml.matchAll(/<f>(.*?)<\/f>/g)].map((m) => m[1]), ['_xlfn.IFS(A1>2,"IFS(x)",TRUE,"no")', "_xlfn.MAXIFS(A1:A1,A1:A1,3)", "SUMIFS(A1:A1,A1:A1,3)", "_xlfn.IFNA(_xlfn.XLOOKUP(3,A1:A1,A1:A1),_xlfn.DAYS(A1,A1))"]);
    assert.deepEqual(again.content.sheets[0].rows.slice(1).map((r) => r[0].formula), rows.slice(1).map((r) => r[0].formula));
  });

  it("a function Cocoon does not know keeps the prefix Excel needs, and a sheet its name", async () => {
    const script = "import openpyxl,sys\nb=openpyxl.Workbook(); s=b.active\nfor r,f in enumerate(['=_xlfn.XLOOKUP(1,A1:A3,B1:B3)', '=_xlfn.TEXTJOIN(\"-\",TRUE,A1:A3)', '=_xlfn.CONCAT(A1,\"_xlfn.IFS(\")', \"='IFS(x)'!A1\"], 1): s.cell(r,3).value=f\nb.create_sheet('IFS(x)')['A1']=5\nb.save(sys.argv[1])";
    const file = path.join(out, "Fonctions.xlsx");
    assert.equal(spawnSync(python, ["-c", script, file]).status, 0);
    const doc = docOf(await files.open(file));
    assert.equal(doc.content.sheets[0].rows[2][2].formula, '=CONCAT(A1,"_xlfn.IFS(")');
    // Every formula is written again, one line lower.
    doc.content.sheets[0].rows.unshift([{ value: "Title" }]);
    const { receipt } = await saveCopy(doc, "xlsx");
    const xml = strFromU8(unzipSync(fs.readFileSync(receipt.targetPath))["xl/worksheets/sheet1.xml"]).replace(/&quot;/g, '"');
    assert.deepEqual([...xml.matchAll(/<f>(.*?)<\/f>/g)].map((m) => m[1]), ["_xlfn.XLOOKUP(1,A1:A3,B1:B3)", '_xlfn.TEXTJOIN("-",TRUE,A1:A3)', '_xlfn.CONCAT(A1,"_xlfn.IFS(")', "'IFS(x)'!A1"]);
  });
  it("hours of an Excel file add up, and an hour typed here is an hour in Excel", async () => {
    const script = "import openpyxl,sys,datetime as d\nb=openpyxl.Workbook(); s=b.active\nfor r,v in enumerate([d.time(8,0), d.time(9,30,15), d.timedelta(hours=26,minutes=30)], 1): s.cell(r,1).value=v\ns['A4']='=SUM(A1:A3)*24'; s['B1']='12:00'\nb.save(sys.argv[1])";
    const file = path.join(out, "Heures.xlsx");
    assert.equal(spawnSync(python, ["-c", script, file]).status, 0);
    const doc = docOf(await files.open(file));
    const { rows } = doc.content.sheets[0];
    assert.deepEqual(rows.slice(0, 3).map((r) => r[0].value), ["08:00", "09:30:15", "26:30"]);
    assert.equal(recalculate(doc.content.sheets)[0].rows[3][0].value.toFixed(3), "44.004");
    rows[0][0] = { value: "7:45" };
    rows[1][1] = { value: "30:00" };
    rows[2][1] = { value: "ratio 3:10" };
    const { receipt, again } = await saveCopy(doc, "xlsx");
    assert.deepEqual(again.content.sheets[0].rows.slice(0, 3).map((r) => r.map((c) => c.value)), [["07:45", "12:00"], ["09:30:15", "30:00"], ["26:30", "ratio 3:10"]]);
    const kinds = spawnSync(python, ["-c", "import openpyxl,sys; s=openpyxl.load_workbook(sys.argv[1]).active; print([[c.data_type, c.number_format] for c in (s['A1'], s['B1'], s['B2'], s['B3'])])", receipt.targetPath], { encoding: "utf8" }).stdout;
    assert.equal(kinds.trim(), "[['d', 'h:mm'], ['s', 'General'], ['d', '[h]:mm'], ['s', 'General']]");
  });

  it("refuses a formula that looks outside or at no sheet, and says which", async () => {
    for (const formula of ['=WEBSERVICE("https://x.org")', "=[autre.xlsx]A!A1", "=Mars!A1"]) {
      const rows = [[{ value: 1 }, { value: 2 }], [{ value: null }, { value: null, formula }]];
      const doc = draft({ kind: "sheet", sheets: [{ id: "n", name: "Feuille 1", rows, charts: [] }] });
      await assert.rejects(files.render(doc, "xlsx", { locale: "en" }), (e) => code("not_allowed")(e) && /cell B2 of “Feuille 1” looks/.test(e.words.en) && /cellule B2 de « Feuille 1 » cherche/.test(e.words.fr), formula);
    }
  });

  it("a column of amounts in a CSV is numbers, in French and in English, and what only looks like one stays words", async () => {
    const column = async (...cells) => {
      const { content } = await files.openUpload("a.csv", Buffer.from(["Titre,Autre", ...cells.map((c) => `"${c}",x`)].join("\n")));
      return content.sheets[0].rows.slice(1).map(([{ value, format }]) => (format ? [value, format] : value));
    };
    assert.deepEqual(await column("9 600,00", "1\u00a0284,50", "", "975,00"), [[9600, "number"], [1284.5, "number"], "", 975]);
    assert.deepEqual(await column("12,50 $", "1 000 $"), [[12.5, "currency"], [1000, "currency"]]);
    assert.deepEqual(await column("$1,284.50", "$7"), [[1284.5, "currency"], [7, "currency"]]);
    assert.deepEqual(await column("1,284.00", "975", "-20"), [[1284, "number"], 975, -20]);
    for (const words of [["9 600,00", "à venir"], ["12", "14"], ["007", "1,50"], ["514 555-0134", "1,50"], ["1,2,3", "4,5,6"], ["2,50 m", "3,10 m"], ["2,7", "6,15"]]) assert.deepEqual(await column(...words), words);
  });

  it("one comma and three digits stay words, unless the rest of the file says which language it is", async () => {
    const totals = async (...lines) => {
      const { rows } = (await files.openUpload("a.csv", Buffer.from(lines.join("\n")))).content.sheets[0];
      const [sheet] = recalculate([{ id: "s", name: "s", charts: [], rows: [...rows, rows[0].map((_, c) => ({ value: null, formula: `=SUM(${"ABC"[c]}1:${"ABC"[c]}${rows.length})` }))] }]);
      return sheet.rows.at(-1).slice(1).map((c) => c.value);
    };
    // Kilograms in French, or thousands in English: nobody can tell.
    assert.deepEqual(await totals("Sac,Masse", 'A,"4,125"', 'B,"7,350"'), [0]);
    assert.deepEqual(await totals("Sac,Masse,Prix", 'A,"4,125","18,40"', 'B,"7,350","31,10"'), [0, 49.5]);
    assert.deepEqual(await totals("Bag,Seats,Price", 'A,"4,125",$18.40', 'B,"7,350",$31.10'), [11475, 49.5]);
    // Without titles the first line counts as well; a year above a column does not.
    assert.deepEqual(await totals('Chauffage,"2 310,00"', 'Ménage,"415,25"', 'Taxes,"100,00"'), [2825.25]);
    const { rows } = (await files.openUpload("a.csv", Buffer.from('Poste,"2025"\nMénage,"415,25"'))).content.sheets[0];
    assert.deepEqual(rows.map((r) => r[1].value), ["2025", 415.25]);
  });

  it("a space before the quotes of a CSV cuts no amount in two", async () => {
    const rowsOf = async (text) => (await files.openUpload("a.csv", Buffer.from(text))).content.sheets[0].rows.map((r) => r.map((c) => c.value));
    assert.deepEqual(await rowsOf('Item, Price\nTable, "1,250.50"\nLamp,  "2,310.00" , "said ""soon"""\n'), [["Item", " Price"], ["Table", 1250.5], ["Lamp", 2310, 'said "soon"']]);
    assert.deepEqual(await rowsOf('Poste; Montant\nLoyer; "1 250,50"\n'), [["Poste", " Montant"], ["Loyer", 1250.5]]);
    // Quotes round a word of the field, or never closed: they are its own.
    assert.deepEqual(await rowsOf('a, "big" table\nb, 5" pipe\nc, "open\nd,e\n'), [["a", ' "big" table'], ["b", ' 5" pipe'], ["c", ' "open'], ["d", "e"]]);
  });

  it("a CSV is saved the way it was written, and new numbers are written like the others of their column", async () => {
    /** Saves, opens again, and the values are the same: what Cocoon writes, Cocoon reads. */
    const saved = async (text, change = () => {}, { reads = true } = {}) => {
      const doc = docOf(await files.openUpload("a.csv", Buffer.from(text)));
      const { rows } = doc.content.sheets[0];
      change(rows);
      const { receipt, again } = await saveCopy(doc, "csv");
      const values = (list) => list.map((r) => r.map(({ value }) => (typeof value === "number" ? Number(value.toPrecision(15)) : value || null)));
      if (reads) assert.deepEqual(values(again.content.sheets[0].rows), values(rows));
      return fs.readFileSync(receipt.targetPath, "utf8").replace("\ufeff", "");
    };
    const line = async (n, ...rest) => (await saved(...rest)).split("\r\n")[n];
    const add = (...values) => (rows) => rows.push(values.map((value) => ({ value })));
    const french = 'Poste,Montant,Jours\r\nMénage,"2 415,25",3\r\nTaxes,"100,00",12\r\n';
    const excel = "Poste;Montant;Note\r\nMénage;2\u00a0415,25;oui, déjà payé\r\nTaxes;100,00;\r\n";
    const dollars = 'Item,Cost\r\nPaint,"$1,310.40"\r\nTape,$6\r\n';
    const twice = "Mois;Coût;Coût\r\nMai;6,00;4,25 $\r\nJuin;6;8,10 $\r\n";
    for (const text of [french, excel, dollars, twice, "a,b\r\n1.50,007\r\n"]) assert.equal(await saved(text), text);
    assert.equal(await line(3, french, add("Total", 12515.5, 15)), 'Total,"12 515,50",15');
    assert.equal(await line(3, excel, add("Total", 12515.5, null)), "Total;12\u00a0515,50;");
    assert.equal(await line(3, dollars, add("Tax", -1196.5)), 'Tax,"-$1,196.50"');
    assert.equal(await line(3, dollars, add("Sum", 40)), "Sum,$40");
    assert.equal(await line(3, twice, add("Total", 12, 12.35)), "Total;12;12,35 $");
    // The noise of a calculation is not written, nor decimals that could be read as something else.
    assert.equal(await line(3, french, add("Reste", 0.1 + 0.2, 7.5)), 'Reste,"0,30","7,50"');
    assert.equal(await line(3, french, add("Taux", 0.125, 1)), 'Taux,"0,1250",1');
    // Whole numbers show no mark: « ; » is of a French Excel, unless the file shows a point.
    assert.equal(await line(2, "Sac;Masse\r\nA;17\r\n", add("B", 8.5)), "B;8,5");
    assert.equal(await line(2, "Bag;Mass\r\nA;17.25\r\n", add("B", 8.5)), "B;8.50");
    // Spaces around a number do not make it a word.
    assert.equal(await line(0, "lot, 31, 47\r\n"), "lot,31,47");
    // When what told the language is gone, the column is written plainly; a word typed in it changes nothing else.
    assert.equal(await line(1, dollars.replaceAll("$", ""), (rows) => Object.assign(rows[1][1], { value: 1310 })), "Paint,1310");
    assert.equal(await line(1, french, (rows) => Object.assign(rows[2][1], { value: "à venir" }), { reads: false }), 'Ménage,"2 415,25",3');
    // A column put in the middle does not take the way of the one it moved; a new title changes nothing.
    assert.equal(await line(1, french, (rows) => rows.forEach((r, i) => r.splice(1, 0, { value: i ? 7 : "Lot" }))), 'Ménage,7,"2 415,25",3');
    assert.equal(await line(3, french, (rows) => Object.assign(rows[0][1], { value: "Coût" }) && add("Total", 12515.5, 15)(rows)), 'Total,"12 515,50",15');
  });

  it("reads and writes CSV, French separators and old accents", async () => {
    const opened = await files.openUpload("Liste.csv", Buffer.from('Nom;Montant;Code\r\n"Côté; ""A""";1 234,5;007\r\n', "latin1"));
    assert.deepEqual(opened.content.sheets[0].rows[1].map((c) => c.value), ['Côté; "A"', 1234.5, "007"]);
    assert.equal(opened.warnings.length, 1);
    const { again } = await saveCopy(docOf(opened), "csv");
    assert.deepEqual(again.content.sheets[0].rows[1].map((c) => c.value), ['Côté; "A"', 1234.5, "007"]);
  });
});

describe("PowerPoint", () => {
  it("edits slides in place, moves, adds and removes them", async () => {
    const opened = await files.open(path.join(examples, "en/projects-briefing.pptx"));
    const doc = docOf(opened);
    const [title, body] = doc.content.slides;
    body.bullets[2] = "Réouverture le 18 mars « enfin »";
    body.bullets.push("Un point de plus");
    body.notes = "Dire merci";
    const chart = { id: "n1", layout: "chart", title: "Dépenses", bullets: [], chart: { type: "bar", labels: ["T1", "T2"], series: [{ name: "Réel", values: [1, 2.5] }] }, notes: "", author: "cocoon" };
    const table = { id: "n2", layout: "table", title: "Étapes", bullets: [], table: { headers: ["Quoi", "Quand"], rows: [["Plan", "Mai"]] }, notes: "", author: "cocoon" };
    doc.content.slides = [body, title, chart, table];
    const { receipt, again } = await saveCopy(doc, "pptx");
    const bare = (list) => list.map(({ id, author, ...s }) => s);
    assert.deepEqual(bare(again.content.slides), bare(doc.content.slides));
    assert.ok(Object.keys(unzipSync(fs.readFileSync(receipt.targetPath))).some((n) => n.startsWith("ppt/charts/chart")));
    doc.content.slides = [title];
    assert.equal((await saveCopy(doc, "pptx")).again.content.slides.length, 1);
  });

  it("saves the copy of a slide with what its slide holds, even when that one is gone", async () => {
    const doc = docOf(await files.open(path.join(examples, "en/projects-briefing.pptx")));
    const slide = doc.content.slides[1];
    const copy = { ...slide, id: `${slide.id}_c_ab12`, title: "Copie" };
    const layouts = async (slides) => {
      const { receipt } = await saveCopy(docOf({ ...doc, content: { kind: "slides", slides } }), "pptx");
      const zip = unzipSync(fs.readFileSync(receipt.targetPath));
      return Object.keys(zip).filter((n) => /slides\/slide\d+\.xml$/.test(n)).sort().map((n) => strFromU8(zip[n]).replace(/<a:t>[^<]*<\/a:t>/g, ""));
    };
    const [one, two] = await layouts([slide, copy]);
    assert.equal(two, one);
    assert.deepEqual(await layouts([copy]), [one]);
  });
});

describe("Email", () => {
  it("opens a received message as an answer to write", async () => {
    const { content } = await files.open(path.join(examples, "en/citizen-inquiry.eml"));
    assert.deepEqual(content.email.to, ["claire.martin@example.org"]);
    assert.equal(content.email.subject, "Re: Question about spring library evening hours");
    assert.deepEqual(content.email.blocks, []);
    assert.match(content.email.replyTo.text, /quiet\nstudy desks/);
  });

  it("writes headers in UTF-8 and never lets a title add one", async () => {
    const email = { to: ["Hélène Côté <h@example.org>", "b@example.org"], cc: [], subject: "Réponse à votre demande : l’été, les heures d’ouverture et la fête\r\nBcc: x@evil.org", blocks: [paragraph("b1", "Bonjour,"), paragraph("b2", "À bientôt « ici ».")] };
    const { receipt, again } = await saveCopy(draft({ kind: "email", email }, "Réponse"), "eml");
    const raw = fs.readFileSync(receipt.targetPath, "latin1");
    assert.ok(raw.split("\r\n").every((l) => l.length <= 78 && /^[\x20-\x7e]*$/.test(l)));
    assert.doesNotMatch(raw, /^Bcc:/m);
    assert.deepEqual(again.content.email.to, ["Hélène Côté <h@example.org>", "b@example.org"]);
    assert.match(again.content.email.subject, /^Réponse à votre demande : l’été, les heures d’ouverture et la fête/);
    assert.deepEqual(again.content.email.blocks.map((b) => b.runs[0].text), ["Bonjour,", "À bientôt « ici »."]);
  });

  it("reads parts, encodings and names of attachments", async () => {
    const raw = ["From: =?ISO-8859-1?Q?Ren=E9e?= <r@example.org>", "Subject: =?UTF-8?B?w4l0w6k=?=", 'Content-Type: multipart/mixed; boundary="x"', "", "--x", "Content-Type: text/html; charset=iso-8859-1", "Content-Transfer-Encoding: quoted-printable", "", "<p>Caf=E9 &amp; th=E9</p><script>no()</script><p>fin</p>", "--x", 'Content-Type: application/pdf; name="plan.pdf"', "Content-Disposition: attachment", "", "AAAA", "--x--"].join("\r\n");
    const { content, warnings } = await files.openUpload("a.eml", Buffer.from(raw));
    assert.deepEqual(content.email.replyTo.text, "Café & thé\n\nfin");
    assert.equal(content.email.replyTo.from, "Renée <r@example.org>");
    assert.equal(content.email.subject, "Re: Été");
    assert.ok(warnings.some((w) => w.fr.includes("plan.pdf")));
  });
});

describe("Text, Markdown, PDF and pictures", () => {
  it("round trip of Markdown", async () => {
    const source = "# Titre\n\nUn **mot** *fort* et snake_case_name.\n\n- un\n  - deux\n1. trois\n\n> « cité »\n\n| A | B |\n| --- | --- |\n| 1 | é\\|è |\n";
    const opened = await files.openUpload("a.md", Buffer.from(source));
    assert.deepEqual(opened.content.blocks.map((b) => b.type), ["heading", "paragraph", "list_item", "list_item", "list_item", "quote", "table"]);
    const { again } = await saveCopy(docOf(opened), "md");
    const bare = (list) => list.map(({ id, ...b }) => b);
    assert.deepEqual(bare(again.content.blocks), bare(opened.content.blocks));
  });

  it("round trip of the looks of words, and of words that look like marks", async () => {
    const runs = [
      { text: "un" }, { text: "believ", italic: true }, { text: "able, 5*3 " }, { text: "one ", italic: true }, { text: "two", bold: true },
      { text: "three", bold: true, italic: true }, { text: "\nfour ", bold: true, underline: true }, { text: "`five` [six](seven) <u>" }, { text: "eight", underline: true }, { text: " a_b_c" },
    ];
    const { again } = await saveCopy(draft({ kind: "text", blocks: [{ id: "b1", type: "paragraph", runs }, { id: "b2", type: "heading", level: 1, runs: [{ text: "Learn C#" }] }] }, "Marks"), "md");
    const letters = (list) => list.flatMap((r) => [...r.text].filter((c) => c.trim()).map((c) => `${c}${r.bold ? "B" : ""}${r.italic ? "I" : ""}${r.underline ? "U" : ""}`)).join(" ");
    assert.equal(letters(again.content.blocks[0].runs), letters(runs));
    assert.equal(again.content.blocks[1].runs[0].text, "Learn C#");
  });

  it("reads the links, the code and the breaks of a file", async () => {
    const { content } = await files.openUpload("a.md", Buffer.from("See [the plan](https://example.org/a_(b)) and `x*y*z`  \nthen\nthe <u>**end**</u>.\n"));
    assert.deepEqual(content.blocks[0].runs, [{ text: "See the plan (https://example.org/a_(b)) and x*y*z\nthen the " }, { text: "end", bold: true, underline: true }, { text: "." }]);
  });

  it("reads a PDF", async () => {
    const report = await files.open(path.join(examples, "fr/rapport-entretien.pdf"));
    assert.equal(report.content.kind, "source");
    assert.ok(report.content.pages[0].text.length > 20);
    assert.equal(report.content.pages[0].ocr, false);
  });

  it("reads a scan with its words found here", { skip: !hasTesseract && "Tesseract is not installed" }, async () => {
    const scan = await files.open(path.join(examples, "fr/facture-numerisee.png"));
    assert.equal(scan.content.mime, "image/png");
    assert.equal(scan.content.pages[0].ocr, true);
    assert.ok(scan.content.pages[0].text.length > 10);
  });

  it("a PDF made for others holds no speaker notes, and no slide or sheet that its file hides", async () => {
    // The same file with one of its parts changed.
    const changed = (file, part, change) => {
      const parts = unzipSync(fs.readFileSync(file));
      const key = Object.keys(parts).filter((one) => part.test(one)).sort()[0];
      const text = strFromU8(parts[key]);
      assert.notEqual(change(text), text, key);
      return Buffer.from(zipSync({ ...parts, [key]: strToU8(change(text)) }));
    };
    const told = async (doc, locale = "en") => (await files.render(doc, "pdf", { locale })).warnings.map((one) => one[locale]).filter((one) => /Left out|Laissé/.test(one));
    const deck = docOf(await files.openUpload("deck.pptx", changed(path.join(examples, "en/projects-briefing.pptx"), /^ppt\/slides\/slide2\.xml$/, (text) => text.replace("<p:sld ", '<p:sld show="0" '))));
    const { slides } = deck.content;
    const [first, second] = slides.map(({ title }) => title);
    slides[0].notes = "Say nothing of the lawsuit";
    slides.push({ ...slides[1], id: `${slides[1].id}_c_x1`, title: "A copy of it" }, { id: "n1", layout: "content", title: "Made here", bullets: ["One"], notes: "", author: "cocoon" });
    assert.deepEqual(await told(deck), ["This file does not hold everything that the original holds. Left out: the hidden slides, the speaker notes."]);
    for (const words of [first, "Made here"]) assert.ok(printed.includes(words), words);
    for (const words of [second, "A copy of it", "lawsuit", "Notes"]) assert.ok(!printed.includes(words), words);
    assert.match((await told(deck, "fr"))[0], /les diapositives masquées, les notes du présentateur\.$/);
    // Everything hidden: it is given whole.
    deck.content.slides = [slides[1]];
    assert.deepEqual([await told(deck), printed.includes(second)], [[], true]);

    const sheet = (id, name) => ({ id, name, rows: [[{ value: `In ${name}` }]], charts: [] });
    const { receipt } = await saveCopy(docOf({ title: "Pay", content: { kind: "sheet", sheets: [sheet("a", "Team"), sheet("b", "Salaries"), sheet("c", "Rooms")] }, warnings: [] }), "xlsx");
    const book = docOf(await files.openUpload("book.xlsx", changed(receipt.targetPath, /^xl\/workbook\.xml$/, (text) => text.replace(/(name="Salaries"[^>]*?)state="visible"/, '$1state="hidden"'))));
    assert.deepEqual(book.content.sheets.map(({ name }) => name), ["Team", "Salaries", "Rooms"]);
    assert.deepEqual(await told(book), ["This file does not hold everything that the original holds. Left out: the hidden sheets."]);
    assert.deepEqual(["In Team", "Salaries", "In Rooms"].map((words) => printed.includes(words)), [true, false, true]);
  });

  it("prints complete pages without a script, or says how", async () => {
    const sheet = docOf(await files.open(path.join(examples, "en/quarterly-budget.xlsx")), { title: "<script>x</script>" });
    const { mime } = await files.render(sheet, "pdf", { locale: "fr" });
    assert.equal(mime, "application/pdf");
    assert.match(printed, /^<!DOCTYPE html>/);
    assert.match(printed, /counter\(page\)/);
    assert.match(printed, /<svg/);
    assert.doesNotMatch(printed, /<script/);
    pdf = false;
    await assert.rejects(files.render(sheet, "pdf", { locale: "fr" }), (e) => code("unsupported")(e) && /browser/.test(e.words.en));
    pdf = true;
  });
});

describe("Saving", () => {
  it("a copy never replaces a file", async () => {
    const doc = draft({ kind: "text", blocks: [paragraph("b1", "un")] }, "Note: été/hiver");
    const names = [];
    for (let i = 0; i < 3; i += 1) names.push(path.basename((await files.save(doc, { format: "txt", mode: "copy" }, null)).targetPath));
    assert.deepEqual(names, ["Note été hiver.txt", "Note été hiver (2).txt", "Note été hiver (3).txt"]);
    assert.ok(fs.readdirSync(out).every((n) => !n.endsWith(".tmp")));
  });

  it("replaces with a backup, restores the exact bytes, refuses a changed file", async () => {
    const target = path.join(out, "avis à remplacer.docx");
    const original = fs.readFileSync(path.join(examples, "fr/avis-bibliotheque.docx"));
    fs.writeFileSync(target, original);
    const opened = await files.open(target);
    const doc = docOf(opened);
    doc.content.blocks[0].runs[0].text = "Titre changé";
    const receipt = await files.save(doc, { format: "docx", mode: "overwrite" }, opened.sourceSha256);
    assert.equal((await files.open(target)).content.blocks[0].runs[0].text, "Titre changé");
    assert.equal(files.receipts(target).length, 1);
    await assert.rejects(files.save(doc, { format: "docx", mode: "overwrite" }, opened.sourceSha256), code("stale"));
    const restored = await files.restore({ ...receipt, targetPath: "/etc/hosts", backupPath: "/etc/passwd" });
    assert.equal(restored.targetPath, target);
    assert.equal(sha(fs.readFileSync(target)), sha(original));
    await assert.rejects(files.restore({ ...receipt, revisionId: "rev-none" }), code("not_found"));
    assert.equal(files.copies().files, 2);
    assert.deepEqual(files.deleteCopies(), { files: 0, bytes: 0 });
    assert.ok(files.receipts(target).every((one) => one.backupPath === null));
    await assert.rejects(files.restore(receipt), code("not_found"));
    assert.equal(sha(fs.readFileSync(target)), sha(original), "the file itself stays");
  });

  it("replaces a private file by a private one", { skip: process.platform === "win32" }, async () => {
    const target = path.join(out, "privé.txt");
    fs.writeFileSync(target, "Un.\n\n\nDeux.", { mode: 0o600 });
    const opened = await files.open(target);
    const doc = docOf(opened);
    doc.content.blocks[0].runs[0].text = "Trois.";
    await files.save(doc, { format: "txt", mode: "overwrite" }, opened.sourceSha256);
    assert.deepEqual([fs.readFileSync(target, "utf8"), fs.statSync(target).mode & 0o777], ["Trois.\n\n\nDeux.", 0o600]);
  });

  it("says what a PDF or a text leaves in the Word file", async () => {
    const zip = unzipSync(fs.readFileSync(path.join(examples, "en/library-renovation-letter.docx")));
    zip["word/header1.xml"] = strToU8('<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>City of Laval</w:t></w:r></w:p></w:hdr>');
    const source = path.join(out, "letterhead.docx");
    fs.writeFileSync(source, zipSync(zip));
    const doc = docOf(await files.open(source));
    assert.ok(doc.warnings.some(({ en }) => /header and footer stay in the Word file/.test(en)), JSON.stringify(doc.warnings));
    for (const format of ["pdf", "txt", "md"]) {
      const { warnings } = await files.render(doc, format, { locale: "en" });
      assert.deepEqual(warnings.map(({ en, fr }) => [/Left out: the header and footer\.$/.test(en), /Laissé de côté : l’en-tête et le pied de page\.$/.test(fr)]), [[true, true]], format);
    }
    assert.deepEqual((await files.render(doc, "docx", { locale: "en" })).warnings, []);
  });

  it("stays inside the granted places and says what it cannot open", async () => {
    const doc = draft({ kind: "text", blocks: [paragraph("b1", "un")] });
    await assert.rejects(files.save(doc, { format: "txt", mode: "copy", path: path.join(root, "ailleurs.txt") }, null), code("not_allowed"));
    await assert.rejects(files.open(path.join(root, "data", "x.docx")), code("not_allowed"));
    await assert.rejects(files.save(doc, { format: "txt", mode: "overwrite" }, null), code("bad_request"));
    await assert.rejects(files.save(doc, { format: "xlsx", mode: "copy" }, null), code("unsupported"));
    await assert.rejects(files.openUpload("a.exe", Buffer.from("MZ")), code("unsupported"));
    await assert.rejects(files.openUpload("a.docx", Buffer.from("not a zip")), code("unsupported"));
  });
});

describe("Reading for the assistant", () => {
  it("opens each example in the language of the person", async () => {
    const { loadBundledExamples } = await load("examplesLoader.js");
    for (const lang of ["en", "fr"]) {
      for (const { filePath } of loadBundledExamples(examples, lang)) {
        assert.equal(path.dirname(filePath), path.join(examples, lang));
        assert.ok(fs.existsSync(filePath), filePath);
      }
    }
    const mail = await files.extract(path.join(examples, "fr/demande-citoyenne.eml"));
    assert.match(mail.text, /Question sur les heures du soir de la bibliothèque[\s\S]*accessibles en fauteuil roulant/);
    const deck = await files.extract(path.join(examples, "fr/bilan-projets.pptx"));
    assert.match(deck.text, /Dépenses à ce jour/);
  });

  it("gives the words and where they are", async () => {
    const budget = await files.extract(path.join(examples, "fr/budget-trimestriel.xlsx"));
    assert.ok(budget.citations.some((c) => c.location === "Budget!A2:D2" && c.excerpt.includes("Chauffage")));
    const pdfWords = await files.extract(path.join(examples, "en/facility-report.pdf"));
    assert.equal(pdfWords.citations[0].location, "page 1");
  });

  it("searches the folders that were allowed", async () => {
    fs.writeFileSync(path.join(out, "horaire.txt"), "La patinoire ouvre samedi à neuf heures.\n");
    const found = await files.searchFolders("patinoire samedi", [out]);
    assert.ok(found.some((c) => c.fileName === "horaire.txt" && /patinoire/.test(c.excerpt)));
    await assert.rejects(files.searchFolders("x", [root]), code("not_allowed"));
  });

  it("finds a word asked in a folder by itself or by its plural, in both languages", async () => {
    const folder = path.join(out, "Words");
    fs.mkdirSync(folder);
    const pairs = "warranty warranties,copy copies,city cities,policy policies,company companies,box boxes,house houses,facture factures,garantie garanties,taxe taxes,bureau bureaux".split(",").map((pair) => pair.split(" "));
    for (const word of pairs.flat()) fs.writeFileSync(path.join(folder, `${word}.txt`), `Note 4: ${word} 12.\n`);
    const model = saying("It is there [1].");
    const box = setup({ model, found: (query) => files.searchFolders(query, [folder]) });
    for (const pair of pairs) for (const word of pair) {
      await box.ask(`What about the ${word}?`, { attachments: [{ kind: "folder", path: "/ok", name: "Words" }] });
      const read = model.calls.at(-1).messages.at(-1).content;
      for (const one of pair) assert.ok(read.includes(`Note 4: ${one} 12.`), `${word}: ${one}`);
    }
  });

  it("names the files it could not read when nothing was found", async () => {
    const folder = path.join(out, "Garage");
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, "liste.txt"), "Deux pneus et une pompe.\n");
    assert.deepEqual(await files.searchFolders("chandelle", [folder]), []);
    fs.writeFileSync(path.join(folder, "facture.pdf"), "%PDF-1.4 cut short");
    const named = (error) => code("unsupported")(error) && ["en", "fr"].every((l) => error.words[l].includes("facture.pdf"));
    await assert.rejects(files.searchFolders("chandelle", [folder]), named);
    assert.equal((await files.searchFolders("pompe", [folder]))[0].fileName, "liste.txt");
  });

  it("keeps the words of a folder sealed, and only while it is allowed", async () => {
    const folder = path.join(root, "Chalet");
    const data = path.join(root, "data");
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, "cles.txt"), "La clé zibeline est sous le pot bleu.\n");
    const holding = (word) => fs.readdirSync(data, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && fs.readFileSync(path.join(f.parentPath, f.name)).includes(word)).map((f) => f.name);
    const sealed = () => fs.readdirSync(path.join(data, "vault"), { recursive: true }).filter((n) => /search.[0-9a-f]+/.test(n)).length;
    const before = sealed();
    const { id } = permissions.grantPath(folder, "directory");
    const twice = await Promise.all([1, 2].map(() => files.searchFolders("zibeline", [folder])));
    for (const found of twice) assert.equal(found[0].fileName, "cles.txt");
    assert.deepEqual(holding("zibeline"), []);
    assert.ok(sealed() > before);
    files.forgetRevoked();
    assert.ok(sealed() > before, "still allowed");
    permissions.revokeGrant(id);
    files.forgetRevoked();
    assert.equal(sealed(), before);
  });
});
