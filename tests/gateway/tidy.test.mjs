// The private copies: a backup lives as long as the person said, an original as long as a document names it.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { root } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { createBus } = await load("gateway/bus.js");
const { createVault } = await load("gateway/vault.js");
const { createTidy } = await load("services/files/tidy.js");
const { LocalBackupManager } = await load("localBackup.js");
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
