// A search reads a large folder in several times: what it keeps between two of them, and what it says is left.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { createFolderSearch } = await load("services/files/search.js");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-folders-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));

describe("the search of the folders", () => {
  let kept, writes, asked, report, hits, search;
  beforeEach(() => {
    [kept, writes, asked, hits] = [new Map(), [], [], []];
    report = () => ({ unreadableFiles: [], leftFiles: [], changed: false });
    const put = (name, value) => (writes.push(name), kept.set(name, value));
    const office = {
      async run(tool, args) {
        asked.push([tool, args]);
        if (tool === "policy_grant") return { id: "g" };
        if (tool === "docs_index_folder") {
          fs.writeFileSync(args.indexPath, `index ${asked.length}`);
          return report(args.folderPath);
        }
        return { results: hits };
      },
    };
    search = createFolderSearch({
      office, dataDir: root,
      grants: { assert: (place) => place },
      stash: { withFolder: (work) => work(fs.mkdtempSync(path.join(root, "work-"))) },
      vault: { list: () => [...kept.keys()], read: (name) => kept.get(name) ?? null, readBytes: (name) => kept.get(name) ?? null, write: put, writeBytes: put, remove: (name) => kept.delete(name) },
    });
  });
  const hit = (name) => ({ sourcePath: `/f/${name}`, fileName: name, location: "line 1", excerpt: name });

  it("has a time to read what is new, and says how many files of all the folders are left", async () => {
    report = (folder) => ({ unreadableFiles: [], leftFiles: folder === "/one" ? ["a.txt", "b.txt"] : ["c.txt"], changed: true });
    hits = [hit("note.txt")];
    const told = [];
    const found = await search.searchFolders("note", ["/one", "/two"], (files) => told.push(files));
    assert.deepEqual([found.map((one) => one.fileName), told], [["note.txt"], [3]]);
    assert.deepEqual(asked.filter(([tool]) => tool === "docs_index_folder").map(([, args]) => args.seconds), [60, 60]);
  });

  it("names the files that could not be read beside what was found", async () => {
    report = (folder) => ({ unreadableFiles: folder === "/one" ? ["torn.pdf"] : ["locked.docx"], leftFiles: [], changed: true });
    hits = [hit("note.txt")];
    const told = [];
    await search.searchFolders("note", ["/one", "/two"], (...said) => told.push(said));
    assert.deepEqual(told, [[0, ["torn.pdf", "locked.docx"]]]);
  });

  it("never says that there is nothing while files are left", async () => {
    const told = [];
    const look = () => search.searchFolders("note", ["/one"], (files) => told.push(files));
    const [nothing, more] = ["I found nothing about this in the files I could read.", " I have not read them all yet, ask again and I go on."];
    const says = (en, fr) => assert.rejects(look(), (error) => (assert.deepEqual([error.code, error.words.en], ["unsupported", en]), assert.match(error.words.fr, fr), true));
    report = () => ({ unreadableFiles: [], leftFiles: ["plan.pdf"], changed: true });
    await says(nothing + more, /pu lire\. Je ne les ai pas encore tous lus, redemandez et je continue\.$/);
    report = () => ({ unreadableFiles: ["torn.pdf"], leftFiles: ["plan.pdf"], changed: true });
    await says(`${nothing} I could not read torn.pdf: the answer may be there.${more}`, /pas pu lire torn\.pdf.*peut-être\. Je ne les ai pas encore tous lus/);
    report = () => ({ unreadableFiles: ["torn.pdf"], leftFiles: [], changed: true });
    await says(`${nothing} I could not read torn.pdf: the answer may be there.`, /peut-être\.$/);
    report = () => ({ unreadableFiles: [], leftFiles: [], changed: true });
    assert.deepEqual([await look(), told], [[], [1, 1]], "and nothing is told once all is read");
  });

  it("seals the index again only when it changed", async () => {
    await search.searchFolders("note", ["/one"]);
    assert.equal(writes.length, 2, "the first time, also of an empty folder");
    await search.searchFolders("note", ["/one"]);
    assert.equal(writes.length, 2);
    report = () => ({ unreadableFiles: [], leftFiles: [], changed: true });
    await search.searchFolders("note", ["/one"]);
    assert.equal(writes.length, 4);
  });

  it("keeps what was read before it was stopped", async () => {
    report = () => {
      throw new Error("stopped");
    };
    await assert.rejects(search.searchFolders("note", ["/one"]));
    assert.equal(writes.length, 2);
  });
});
