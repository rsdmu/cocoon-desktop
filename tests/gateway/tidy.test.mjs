// The private copies: a backup lives as long as the person said, an original as long as a document names it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { spawnSync } from "node:child_process";
import { root } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { createBus } = await load("gateway/bus.js");
const { createVault } = await load("gateway/vault.js");
const { createTidy } = await load("services/files/tidy.js");
const { LocalBackupManager } = await load("localBackup.js");
const { PermissionStore } = await load("permissions.js");
const { Receipts } = await load("receipts.js");
const DAY = 86_400_000;

let folder, vault, bus, backups, days, forgot, tidy;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(fs.realpathSync(root), "tidy"));
  vault = createVault({ dir: path.join(folder, "vault"), keeper: { masterKey: () => Buffer.alloc(32, 7) } });
  bus = createBus();
  backups = new LocalBackupManager(folder, vault);
  [days, forgot] = [null, []];
  tidy = createTidy({ vault, bus, settings: { get: () => ({ keepHistoryDays: days }) }, backups, forget: (kept) => forgot.push([...kept]) });
});
const soon = () => new Promise((resolve) => setTimeout(resolve, 120));
const old = (ago) => `rev-${Date.now() - ago * DAY}-0a1b2c3d`;

describe("the copies made before a file is replaced", () => {
  it("stay when nobody set a limit, also after the last conversation is deleted", async () => {
    const [ancient, recent] = [old(4000), old(1)];
    for (const name of [ancient, recent]) vault.writeBytes(`backups/${name}`, Buffer.from("before"));
    tidy.now();
    bus.emit({ type: "session_deleted", sessionId: "s1" });
    await soon();
    assert.equal(forgot.length, 2, "one pass at start, one after the conversation");
    tidy.dispose();
    assert.deepEqual([...backups.kept()].sort(), [ancient, recent].sort());
  });
  it("leave after the days that the person chose, and with 0 when the app closes", () => {
    const [ancient, recent] = [old(31), old(29)];
    for (const name of [ancient, recent]) vault.writeBytes(`backups/${name}`, Buffer.from("before"));
    days = 30;
    tidy.now();
    assert.deepEqual([...backups.kept()], [recent]);
    days = 0;
    const ofNow = old(-0.01);
    vault.writeBytes(`backups/${ofNow}`, Buffer.from("before"));
    tidy.now();
    assert.deepEqual([...backups.kept()], [ofNow], "one can still go back while the app is open");
    tidy.dispose();
    assert.deepEqual([...backups.kept()], []);
  });
  it("are counted, and leave when the person says so; the files they were made for stay", async () => {
    assert.deepEqual(backups.size(), { files: 0, bytes: 0 });
    const target = path.join(folder, "letter.txt");
    fs.writeFileSync(target, "a".repeat(5000));
    for (const content of ["b".repeat(3000), "the last words"]) await backups.writeAtomicWithBackup({ targetPath: target, content, summary: "x" });
    const { files, bytes } = backups.size();
    assert.equal(files, 2);
    assert.ok(bytes >= 8000 && bytes < 8200, `${bytes}`);
    vault.write("docs/d1", { title: "a document" });
    assert.deepEqual(backups.clear(), { files: 0, bytes: 0 });
    assert.equal(fs.readFileSync(target, "utf8"), "the last words");
    assert.deepEqual(vault.read("docs/d1"), { title: "a document" });
  });
  it("one that the disk does not let go stays counted, and keeps none of the others", () => {
    const [stuck, first, last] = [old(2), old(3), old(1)];
    for (const name of [stuck, first, last]) vault.writeBytes(`backups/${name}`, Buffer.from("before"));
    const held = new LocalBackupManager(folder, { ...vault, remove: (name) => { if (name.endsWith(stuck)) throw new Error("busy"); vault.remove(name); } });
    assert.equal(held.clear().files, 1);
    assert.deepEqual([...backups.kept()], [stuck]);
  });
  it("can still be given back, sealed until then", async () => {
    const target = path.join(folder, "letter.txt");
    fs.writeFileSync(target, "the first words");
    await backups.writeAtomicWithBackup({ targetPath: target, content: "others", summary: "x" });
    tidy.now();
    const [name] = backups.kept();
    assert.equal(vault.readBytes(`backups/${name}`).toString(), "the first words");
    const files = fs.readdirSync(path.join(folder, "vault"), { recursive: true }).map((one) => path.join(folder, "vault", one)).filter((one) => fs.statSync(one).isFile());
    assert.ok(files.length && files.every((one) => !fs.readFileSync(one).includes("the first words")));
  });
});

describe("a copy that is being written", () => {
  const seen = () => fs.readdirSync(folder).filter((name) => name.endsWith(".tmp"));
  it("does not stay beside the file, whatever stops it", async () => {
    const target = path.join(folder, "letter.txt");
    assert.throws(() => backups.beside(folder, Buffer.from("secret"), () => { throw new Error("full"); }), /full/);
    fs.mkdirSync(target); // A folder of that name: nothing can take its place.
    await assert.rejects(backups.writeAtomicWithBackup({ targetPath: target, content: "secret", summary: "x" }));
    assert.deepEqual([seen(), vault.list("unfinished")], [[], []]);
  });
  it("goes at the next start when the power failed, and nothing else does", () => {
    let left;
    // As the power would: the copy is written, and no more of the program runs.
    assert.throws(() => new LocalBackupManager(folder, { ...vault, remove: () => { throw new Error("off"); } }).beside(folder, Buffer.from("secret"), (temporary) => { left = temporary; throw new Error("off"); }));
    fs.writeFileSync(left, "secret");
    const mine = path.join(folder, "mine.cocoon.tmp");
    fs.writeFileSync(mine, "of the person");
    vault.writeBytes("unfinished/0a", Buffer.from(mine)); // A note that does not name its own copy.
    new LocalBackupManager(folder, vault);
    assert.deepEqual([seen(), fs.existsSync(left)], [["mine.cocoon.tmp"], false]);
  });
});

describe("what was saved, and where", () => {
  const receipt = (at, file, more = {}) => ({ revisionId: old(at), targetPath: path.join(folder, file), backupPath: null, previousSha256: null, newSha256: `sum of ${file} ${at}`, createdAt: new Date(Date.now() - at * DAY).toISOString(), summary: "Saved “Layoffs in March”", unsupportedWarnings: [], ...more });
  const inClear = () => fs.readdirSync(folder, { recursive: true }).map((one) => path.join(folder, one)).filter((one) => fs.statSync(one).isFile() && fs.readFileSync(one).includes("Layoffs"));
  it("is sealed, and what the first versions wrote in clear is taken over", () => {
    const before = [receipt(3, "a.docx"), { ...receipt(2, "a.docx"), revisionId: "rev-1700000000000-letter to Ana (2).docx" }];
    const file = path.join(folder, "cocoon-permissions.json");
    const grant = { id: "g1", path: folder, kind: "directory", grantedAt: "", readOnly: false };
    fs.writeFileSync(file, JSON.stringify({ version: 1, grants: [grant], revisions: Object.fromEntries(before.map((one) => [one.revisionId, one])) }));
    const receipts = new PermissionStore(folder).handOver((older) => new Receipts(vault, older));
    receipts.record(receipt(1, "b.docx"));
    assert.deepEqual([inClear(), JSON.parse(fs.readFileSync(file, "utf8"))], [[], { version: 1, grants: [grant] }]);
    const again = new PermissionStore(folder).handOver((older) => new Receipts(vault, older));
    assert.deepEqual(again.of(path.join(folder, "a.docx")).map(({ newSha256 }) => newSha256), ["sum of a.docx 2", "sum of a.docx 3"]);
    assert.equal(again.get(before[1].revisionId).summary, before[1].summary);
  });
  it("goes when neither a copy of the older file nor a document needs it", () => {
    const receipts = new Receipts(vault);
    const [first, last, restorable, other] = [receipt(4, "a.docx"), receipt(3, "a.docx"), receipt(2, "b.docx"), receipt(1, "c.docx")];
    for (const one of [first, last, restorable, other]) receipts.record(one);
    vault.writeBytes(`backups/${restorable.revisionId}`, Buffer.from("before"));
    vault.write("docs/d1", { title: "a", sourcePath: null, savedPath: first.targetPath });
    const all = createTidy({ vault, bus, settings: { get: () => ({ keepHistoryDays: null }) }, backups, forget: (_, named) => receipts.tidy(backups.kept(), named) });
    all.now();
    assert.deepEqual(vault.list("receipts"), [last, restorable].map((one) => `receipts/${one.revisionId}`).sort());
    vault.remove("docs/d1");
    backups.clear();
    all.now();
    assert.deepEqual([vault.list("receipts"), receipts.of(last.targetPath)], [[], []]);
    all.dispose();
  });
});

describe("large files given in a browser", () => {
  it("leave the folder of the system when the Cocoon that held them did not end by itself", async () => {
    const { createUploads } = await load("gateway/docs/uploads.js");
    const { tmpdir } = await import("node:os");
    const gone = spawnSync(process.execPath, ["-e", ""]).pid;
    const [dead, alive] = [gone, process.pid].map((pid) => fs.mkdtempSync(path.join(tmpdir(), `cocoon-uploads-${pid}-`)));
    for (const one of [dead, alive]) fs.writeFileSync(path.join(one, "up_1"), "secret");
    createUploads();
    assert.deepEqual([fs.existsSync(dead), fs.existsSync(alive)], [false, true]);
    fs.rmSync(alive, { recursive: true });
  });
});
