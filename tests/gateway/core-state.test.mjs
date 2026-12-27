import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { load } from "./_dist.mjs";

const { createBus } = await load("gateway/bus.js");
const { createVault } = await load("gateway/vault.js");
const { createFileKeeper } = await load("gateway/keeper.js");
const { createSettings } = await load("gateway/settings.js");
const { createGrants } = await load("services/grants.js");
const { createSessions } = await load("gateway/sessions.js");
const { createApprovals } = await load("gateway/approvals.js");
const { PermissionStore } = await load("permissions.js");

const posix = process.platform !== "win32";
const mode = (file) => fs.statSync(file).mode & 0o777;
const code = (expected) => (error) => {
  assert.equal(error.code, expected, error.message);
  assert.ok(error.words.en && error.words.fr);
  return true;
};

let dir;
let vaultDir;
let vault;
let bus;
let events;
let quiet;

const openVault = () => createVault({ dir: vaultDir, keeper: createFileKeeper(dir) });
const sealed = (name) => path.join(vaultDir, `${name}.sealed`);
const only = (type) => events.filter((event) => event.type === type);

beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-core-")));
  vaultDir = path.join(dir, "vault");
  vault = openVault();
  bus = createBus();
  events = [];
  bus.on((event) => events.push(event));
  quiet = mock.method(console, "error", () => {});
});

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  fs.rmSync(dir, { recursive: true, force: true });
});

const makeSettings = () => createSettings({ vault, bus, defaultSaveFolder: path.join(dir, "Saved") });

function world({ docs = {} } = {}) {
  const settings = makeSettings();
  const dropped = [];
  const sessions = createSessions({
    vault,
    bus,
    settings,
    docSummary: (id) => docs[id] ?? null,
    dropDoc: (id) => dropped.push(id),
  });
  return { settings, sessions, dropped, docs };
}

let count = 0;
const message = (sessionId, values = {}) => ({
  id: `m_${++count}`,
  sessionId,
  role: "user",
  text: "",
  createdAt: new Date().toISOString(),
  status: "done",
  steps: [],
  citations: [],
  attachments: [],
  ...values,
});
const doc = (id) => ({ id, title: id, kind: "text", origin: "draft", sourcePath: null, updatedAt: "", unsaved: false });

describe("bus", () => {
  it("keeps going when a listener fails, and stops telling who left", () => {
    const seen = [];
    bus.on(() => {
      throw new Error("no");
    });
    const off = bus.on((event) => seen.push(event.type));
    bus.emit({ type: "ping", at: "" });
    off();
    bus.emit({ type: "ping", at: "" });
    assert.deepEqual(seen, ["ping"]);
  });
});

describe("keeper", () => {
  it("makes one private key and gives it again", () => {
    const first = createFileKeeper(dir).masterKey();
    assert.equal(first.length, 32);
    assert.deepEqual(createFileKeeper(dir).masterKey(), first);
    if (posix) assert.equal(mode(path.join(dir, "vault.key")), 0o600);
  });

  it("sets a key of the wrong size aside", () => {
    fs.writeFileSync(path.join(dir, "vault.key"), "short");
    assert.equal(createFileKeeper(dir).masterKey().length, 32);
    assert.ok(fs.readdirSync(dir).some((name) => name.endsWith(".damaged")));
  });
});

describe("vault", () => {
  it("keeps records and bytes, private and unreadable on disk", () => {
    vault.write("notes/a", { words: "été secret" });
    vault.writeBytes("notes/b", Buffer.from([0, 1, 255]));
    assert.deepEqual(openVault().read("notes/a"), { words: "été secret" });
    assert.deepEqual([...vault.readBytes("notes/b")], [0, 1, 255]);
    assert.deepEqual(vault.list("notes"), ["notes/a", "notes/b"]);
    assert.deepEqual(vault.list("nothing"), []);
    assert.equal(vault.read("notes/none"), null);
    assert.ok(!fs.readFileSync(sealed("notes/a")).includes("secret"));
    assert.deepEqual(fs.readdirSync(path.join(vaultDir, "notes")), ["a.sealed", "b.sealed"]);
    if (posix) {
      assert.equal(mode(sealed("notes/a")), 0o600);
      assert.equal(mode(path.join(vaultDir, "notes")), 0o700);
      assert.equal(mode(vaultDir), 0o700);
    }
    vault.remove("notes/a");
    vault.remove("notes/a");
    assert.equal(vault.read("notes/a"), null);
  });

  it("uses a fresh nonce at each write", () => {
    vault.write("notes/a", 1);
    const before = fs.readFileSync(sealed("notes/a"));
    vault.write("notes/a", 1);
    assert.notDeepEqual(fs.readFileSync(sealed("notes/a")).subarray(4, 16), before.subarray(4, 16));
  });

  it("keeps names that differ only by their capitals apart", () => {
    vault.write("notes/Ab", 1);
    vault.write("notes/ab", 2);
    assert.equal(vault.read("notes/Ab"), 1);
    assert.equal(vault.read("notes/ab"), 2);
    assert.deepEqual(vault.list("notes"), ["notes/Ab", "notes/ab"]);
  });

  it("refuses names that leave the folder", () => {
    for (const name of ["../x", "a/../x", "/etc/x", "a//b", "", "a/.hidden", "a\\b", "a/b\0", ".."]) {
      assert.throws(() => vault.write(name, 1), code("bad_request"), name);
      assert.throws(() => vault.read(name), code("bad_request"), name);
      assert.throws(() => vault.remove(name), code("bad_request"), name);
      assert.throws(() => vault.list(name), code("bad_request"), name);
    }
  });

  it("sets a changed file aside, wherever the change is", () => {
    for (const at of [0, 5, 20, -1]) {
      vault.write("notes/a", { ok: true });
      const bytes = fs.readFileSync(sealed("notes/a"));
      const index = at < 0 ? bytes.length + at : at;
      bytes[index] ^= 1;
      fs.writeFileSync(sealed("notes/a"), bytes);
      assert.equal(vault.read("notes/a"), null);
      assert.ok(!fs.existsSync(sealed("notes/a")));
    }
    assert.ok(fs.existsSync(`${sealed("notes/a")}.damaged`));
    assert.equal(quiet.mock.callCount(), 4);
    assert.equal(vault.read("notes/a"), null);
    assert.equal(quiet.mock.callCount(), 4, "said once");
    assert.deepEqual(vault.list("notes"), []);
  });

  it("does not open a file put in the place of another, nor a cut or an empty one", () => {
    vault.write("notes/a", "a");
    vault.write("notes/b", "b");
    fs.copyFileSync(sealed("notes/a"), sealed("notes/b"));
    assert.equal(vault.read("notes/b"), null);
    assert.equal(vault.read("notes/a"), "a");
    fs.truncateSync(sealed("notes/a"), 10);
    assert.equal(vault.read("notes/a"), null);
    fs.writeFileSync(sealed("notes/c"), "");
    assert.equal(vault.read("notes/c"), null);
  });

  it("does not open with another key", () => {
    vault.write("notes/a", "a");
    const other = createVault({ dir: vaultDir, keeper: { masterKey: () => Buffer.alloc(32, 7) } });
    assert.equal(other.read("notes/a"), null);
  });
});

describe("settings", () => {
  it("starts with the defaults, keeps what changes and says it", () => {
    const settings = makeSettings();
    assert.equal(settings.get().saveFolder, path.join(dir, "Saved"));
    settings.patch({ locale: "fr", letterhead: { name: "Ève" } });
    assert.equal(only("settings").length, 1);
    const again = makeSettings().get();
    assert.equal(again.locale, "fr");
    assert.deepEqual(again.letterhead, { name: "Ève", signature: "" });
  });

  it("opens what an older version saved, without the settings that are gone", () => {
    const { chatSide, ...now } = { ...makeSettings().get(), chatSide: "left" };
    vault.write("app/settings", { ...now, chatSide, chatWidth: 0.4, locale: "fr", tone: "warm" });
    const settings = makeSettings();
    assert.deepEqual(settings.get(), { ...now, locale: "fr", tone: "warm" });
    settings.patch({ theme: "dark" });
    assert.deepEqual(makeSettings().get(), { ...now, locale: "fr", tone: "warm", theme: "dark" });
  });

  it("refuses every wrong value and changes nothing", () => {
    const settings = makeSettings();
    const wrong = [
      { locale: "de" }, { theme: 1 }, { textSize: "huge" }, { chatSide: "left" },
      { tone: "rude" }, { terminology: "x" }, { terminology: [{ use: 1 }] }, { letterhead: null }, { saveFolder: "relative" },
      { saveFolder: "/a\0b" }, { exportStyle: "x" }, { keepHistoryDays: 7 }, { shortcuts: { send: "a b" } },
      { shortcuts: { unknown: "Enter" } }, { updatesOptIn: "yes" }, { onboarded: 1 }, { other: 1 },
      JSON.parse('{"__proto__": {"x": 1}}'), null, [],
    ];
    for (const values of wrong) assert.throws(() => settings.patch(values), code("bad_request"), JSON.stringify(values));
    assert.throws(() => settings.patch({ locale: "fr", theme: "x" }), code("bad_request"));
    assert.equal(settings.get().locale, "en");
    assert.equal(only("settings").length, 0);
  });

  it("cleans words and merges shortcuts", () => {
    const settings = makeSettings();
    const next = settings.patch({
      terminology: [{ use: " courriel ", insteadOf: "email" }, { use: "courriel", insteadOf: "email" }, { use: "", insteadOf: "x" }],
      shortcuts: { save: "Mod+Shift+S", search: "" },
    });
    assert.deepEqual(next.terminology, [{ use: "courriel", insteadOf: "email" }]);
    assert.equal(next.shortcuts.save, "Mod+Shift+S");
    assert.equal(next.shortcuts.search, "");
    assert.equal(next.shortcuts.send, "Enter");
  });

  it("goes back to the defaults by key, or whole", () => {
    const settings = makeSettings();
    settings.patch({ locale: "fr", theme: "dark", onboarded: true, saveFolder: dir });
    assert.equal(settings.reset(["theme"]).theme, "system");
    assert.equal(settings.get().locale, "fr");
    assert.throws(() => settings.reset(["nope"]), code("bad_request"));
    const all = settings.reset();
    assert.equal(all.locale, "en");
    assert.equal(all.saveFolder, path.join(dir, "Saved"));
    assert.equal(all.onboarded, true);
  });

  it("survives a damaged record and wrong stored values", () => {
    vault.write("app/settings", { locale: "fr", theme: "neon" });
    assert.equal(makeSettings().get().locale, "fr");
    assert.equal(makeSettings().get().theme, "system");
    fs.writeFileSync(sealed("app/settings"), "garbage");
    assert.equal(makeSettings().get().locale, "en");
  });
});

describe("grants", () => {
  const make = () => {
    const settings = makeSettings();
    const store = new PermissionStore(path.join(dir, "data"));
    return { settings, store, grants: createGrants({ store, bus, settings }) };
  };

  it("allows what was granted and nothing else", () => {
    const { grants } = make();
    const work = path.join(dir, "work");
    fs.mkdirSync(work);
    fs.writeFileSync(path.join(work, "a.txt"), "a");
    fs.writeFileSync(path.join(dir, "b.txt"), "b");
    assert.throws(() => grants.assert(path.join(work, "a.txt"), "read"), code("not_allowed"));
    const grant = grants.grant(work, "directory");
    assert.equal(grants.assert(path.join(work, "a.txt"), "read"), path.join(work, "a.txt"));
    assert.equal(grants.assert(path.join(work, "new", "deep.txt"), "write"), path.join(work, "new", "deep.txt"));
    assert.throws(() => grants.assert(path.join(work, "..", "b.txt"), "read"), code("not_allowed"));
    grants.revoke(grant.id);
    grants.revoke(grant.id);
    assert.throws(() => grants.assert(path.join(work, "a.txt"), "write"), code("not_allowed"));
    assert.deepEqual(only("grants").map((event) => event.grants.length), [1, 0]);
  });

  it("follows links to their real place", { skip: !posix }, () => {
    const { grants } = make();
    const work = path.join(dir, "work");
    const outside = path.join(dir, "outside");
    fs.mkdirSync(work);
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(work, "link"));
    fs.symlinkSync(path.join(outside, "later.txt"), path.join(work, "dangling.txt"));
    fs.symlinkSync(path.join(work, "loop"), path.join(work, "loop"));
    grants.grant(work, "directory");
    for (const target of ["link/a.txt", "link/new/deep/a.txt", "dangling.txt"]) {
      assert.throws(() => grants.assert(path.join(work, target), "write"), code("not_allowed"), target);
    }
    assert.throws(() => grants.assert(path.join(work, "loop"), "read"), code("bad_request"));
  });

  it("refuses paths that are wrong, missing or of the other kind", () => {
    const { grants } = make();
    fs.writeFileSync(path.join(dir, "b.txt"), "b");
    assert.throws(() => grants.grant("relative", "file"), code("bad_request"));
    assert.throws(() => grants.assert("", "read"), code("bad_request"));
    assert.throws(() => grants.grant(path.join(dir, "none"), "file"), code("not_found"));
    assert.throws(() => grants.grant(dir, "file"), code("bad_request"));
    assert.throws(() => grants.grant(path.join(dir, "b.txt"), "directory"), code("bad_request"));
    assert.throws(() => grants.grant(dir, "other"), code("bad_request"));
  });

  it("saves in the folder of the settings only when it is allowed", () => {
    const { grants, settings } = make();
    assert.equal(grants.saveFolder(), path.join(dir, "data", "outputs"));
    const work = path.join(dir, "work");
    fs.mkdirSync(work);
    grants.grant(work, "directory");
    settings.patch({ saveFolder: path.join(work, "letters") });
    assert.equal(grants.saveFolder(), path.join(work, "letters"));
    assert.ok(fs.existsSync(path.join(work, "letters")));
  });
});

describe("sessions", () => {
  it("creates, titles from the first words, renames and pins", () => {
    const { sessions } = world();
    const a = sessions.create({ origin: "desktop" });
    assert.equal(a.title, "", "the screens find a name for it");
    const long = "Écrire une lettre à la Ville de Québec pour demander le report de la réunion du mois prochain";
    sessions.putMessage(message(a.id, { text: long }));
    const title = sessions.get(a.id).title;
    assert.ok(title.startsWith("Écrire une lettre") && title.endsWith("…") && title.length <= 61, title);
    sessions.putMessage(message(a.id, { text: "Another" }));
    assert.equal(sessions.get(a.id).title, title);
    assert.equal(sessions.patch(a.id, { title: " My  letter ", pinned: true }).title, "My letter");
    assert.equal(sessions.patch(a.id, { title: "" }).title, title);
    assert.throws(() => sessions.patch(a.id, { title: 3 }), code("bad_request"));
    assert.throws(() => sessions.patch(a.id, { activeDocId: "d_x" }), code("bad_request"));
    assert.throws(() => sessions.get("s_none"), code("not_found"));
    assert.throws(() => sessions.getMessage("m_none"), code("not_found"));
  });

  it("titles a message without words from what is attached", () => {
    const { sessions } = world();
    const a = sessions.create({ origin: "desktop" });
    sessions.putMessage(message(a.id, { attachments: [{ kind: "file", path: "/x/Budget.xlsx", name: "Budget.xlsx" }] }));
    assert.equal(sessions.get(a.id).title, "Budget.xlsx");
  });

  it("finds a conversation by the name of its document, and not by a name nobody gave", () => {
    const docs = { d_1: { id: "d_1", title: "Prévisions du trimestre", kind: "sheet", origin: "opened", updatedAt: "", unsaved: false } };
    const { sessions } = world({ docs });
    const { id } = sessions.create({ origin: "desktop" });
    sessions.attachDoc(id, "d_1");
    sessions.create({ origin: "desktop" });
    assert.deepEqual(sessions.list("previsions").map((s) => s.id), [id]);
    assert.deepEqual(sessions.list("conversation"), []);
  });

  it("lists pinned first, then the latest, and searches without accents", () => {
    mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
    const { sessions } = world();
    const [a, b, c] = ["A", "B", "C"].map((title) => {
      mock.timers.tick(1000);
      return sessions.create({ title, origin: "browser" }).id;
    });
    sessions.patch(a, { pinned: true });
    assert.deepEqual(sessions.list().map((s) => s.id), [a, c, b]);
    mock.timers.tick(1000);
    sessions.putMessage(message(b, { text: "La réunion d’été" }));
    assert.deepEqual(sessions.list().map((s) => s.id), [a, b, c]);
    assert.deepEqual(sessions.list("ETE reunion").map((s) => s.id), [b]);
    assert.deepEqual(sessions.list("réunion d'été").map((s) => s.id), [b]);
    assert.deepEqual(sessions.list("hiver"), []);
    assert.equal(sessions.list("  ").length, 3);
  });

  it("writes little while words stream, and all at the end", () => {
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
    const { sessions } = world();
    const { id } = sessions.create({ origin: "desktop" });
    const answer = message(id, { role: "assistant", status: "streaming" });
    sessions.putMessage(answer);
    assert.equal(sessions.get(id).running, true);
    const write = mock.method(vault, "write");
    events.length = 0;
    for (let i = 0; i < 100; i += 1) {
      answer.text += "word ";
      sessions.putMessage(answer);
      mock.timers.tick(20);
    }
    assert.ok(write.mock.callCount() >= 3 && write.mock.callCount() <= 4, String(write.mock.callCount()));
    assert.equal(events.length, 0, "words have their own event");
    sessions.putMessage({ ...answer, docId: "d_1" });
    assert.equal(only("message").length, 1);
    sessions.putMessage({ ...answer, docId: "d_1", status: "done" });
    assert.equal(vault.read(`sessions/${id}`).messages[0].status, "done");
    assert.equal(only("message").length, 2);
    assert.equal(only("session").at(-1).session.running, false);
    const total = write.mock.callCount();
    mock.timers.tick(5000);
    assert.equal(write.mock.callCount(), total);
  });

  it("flush writes what waits", () => {
    const { sessions } = world();
    const { id } = sessions.create({ origin: "desktop" });
    const answer = message(id, { role: "assistant", status: "streaming" });
    sessions.putMessage(answer);
    sessions.putMessage({ ...answer, text: "half" });
    assert.equal(vault.read(`sessions/${id}`).messages[0].text, "");
    sessions.flush();
    assert.equal(vault.read(`sessions/${id}`).messages[0].text, "half");
  });

  it("goes on when the disk is full, and tries again", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    const { sessions } = world();
    const { id } = sessions.create({ origin: "desktop" });
    const broken = mock.method(vault, "write", () => {
      throw new Error("ENOSPC");
    });
    sessions.putMessage(message(id, { text: "kept" }));
    broken.mock.restore();
    mock.timers.tick(5000);
    assert.equal(vault.read(`sessions/${id}`).messages[0].text, "kept");
  });

  it("closes at start what a crash left open, and skips damaged records", () => {
    const first = world().sessions;
    const { id } = first.create({ origin: "desktop" });
    const lost = first.create({ origin: "desktop" }).id;
    const step = { id: "st", kind: "think", label: { en: "", fr: "" }, status: "running", startedAt: "" };
    first.putMessage(message(id, { id: "m_crash", role: "assistant", status: "streaming", text: "half", steps: [step] }));
    createApprovals({ sessions: first, bus }).ask(request(id));
    fs.writeFileSync(sealed(`sessions/${lost}`), "garbage");
    vault.write("sessions/s_odd", { id: "other" });
    vault = openVault();
    const second = world().sessions;
    assert.deepEqual(second.list().map((s) => s.id), [id]);
    assert.equal(second.list()[0].running, false);
    const after = second.getMessage("m_crash");
    assert.equal(after.status, "stopped");
    assert.equal(after.text, "half");
    assert.equal(after.steps[0].status, "failed");
    assert.equal(second.get(id).approvals[0].status, "expired");
    assert.throws(() => createApprovals({ sessions: second, bus }).decide(second.get(id).approvals[0].id, true), code("bad_request"));
  });

  it("gives the comparison of an answer again after a restart, whole", () => {
    const first = world().sessions;
    const { id } = first.create({ origin: "desktop" });
    const [older, newer] = ["a.docx", "b.docx"].map((fileName) => ({ sourcePath: `/me/${fileName}`, fileName }));
    const at = (file, excerpt) => ({ ...file, location: "paragraph 2", excerpt });
    const compared = {
      before: older, after: newer, notes: [{ en: "The pictures are not compared.", fr: "Les images ne sont pas comparées." }],
      differences: [{ id: "d_1", kind: "changed", before: "At nine.", after: "At ten.", from: at(older, "At nine."), to: at(newer, "At ten.") }],
    };
    first.putMessage(message(id, { id: "m_both", role: "assistant", compared }));
    vault = openVault();
    assert.deepEqual(world().sessions.getMessage("m_both").compared, compared);
  });

  it("follows its documents and drops the orphans once", () => {
    const { sessions, dropped } = world({ docs: { d_1: doc("d_1"), d_2: doc("d_2") } });
    const a = sessions.create({ origin: "desktop" }).id;
    const b = sessions.create({ origin: "desktop" }).id;
    sessions.attachDoc(a, "d_1");
    sessions.attachDoc(a, "d_2");
    sessions.attachDoc(b, "d_1");
    assert.equal(sessions.get(a).activeDocId, "d_2");
    assert.equal(sessions.patch(a, { activeDocId: "d_1" }).activeDocId, "d_1");
    assert.equal(sessions.sessionOfDoc("d_2"), a);
    assert.equal(sessions.sessionOfDoc("d_9"), null);
    sessions.detachDoc(a, "d_1");
    sessions.detachDoc(a, "d_1");
    assert.deepEqual(dropped, []);
    assert.equal(sessions.get(a).activeDocId, "d_2");
    sessions.remove(b);
    assert.deepEqual(dropped, ["d_1"]);
    sessions.removeAll();
    assert.deepEqual(dropped, ["d_1", "d_2"]);
    assert.deepEqual(only("session_deleted").map((event) => event.sessionId), [b, a]);
    assert.deepEqual(vault.list("sessions"), []);
  });

  it("ignores the last words of an answer whose conversation was deleted", () => {
    const { sessions } = world();
    const { id } = sessions.create({ origin: "desktop" });
    const answer = message(id, { role: "assistant", status: "streaming" });
    sessions.putMessage(answer);
    sessions.remove(id);
    sessions.putMessage({ ...answer, status: "done" });
    assert.deepEqual(vault.list("sessions"), []);
    assert.throws(() => sessions.putMessage(message("s_never")), code("not_found"));
  });

  it("sweeps what is older than the setting, never what runs", () => {
    mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
    const { sessions, settings } = world();
    const old = sessions.create({ origin: "desktop" }).id;
    const running = sessions.create({ origin: "desktop" }).id;
    sessions.putMessage(message(running, { role: "assistant", status: "streaming" }));
    mock.timers.tick(31 * 86_400_000);
    const recent = sessions.create({ origin: "desktop" }).id;
    sessions.sweep();
    assert.equal(sessions.list().length, 3);
    settings.patch({ keepHistoryDays: 30 });
    sessions.sweep();
    assert.deepEqual(sessions.list().map((s) => s.id).sort(), [recent, running].sort());
    assert.throws(() => sessions.get(old), code("not_found"));
  });

  it("deletes nothing by itself until the person sets a limit", () => {
    mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
    const { sessions, settings } = world();
    assert.equal(settings.get().keepHistoryDays, null);
    sessions.create({ origin: "desktop" });
    mock.timers.tick(20 * 365 * 86_400_000);
    sessions.sweep();
    sessions.dispose();
    const next = world();
    next.sessions.sweep();
    assert.equal(next.sessions.list().length, 1);
    next.settings.patch({ keepHistoryDays: 90 });
    assert.equal(world().settings.get().keepHistoryDays, 90, "what the person chose is kept");
    next.settings.patch({ keepHistoryDays: null });
    assert.equal(world().settings.get().keepHistoryDays, null);
  });
  it("the 90 days that an older Cocoon wrote for everybody are no choice", () => {
    for (const [saved, days] of [[90, null], [30, 30], [365, 365], [0, 0]]) {
      const { settings } = world();
      vault.write("app/settings", { ...settings.get(), saveFolder: "", tone: "warm", keepHistoryDays: saved });
      const next = world().settings;
      assert.deepEqual([next.get().keepHistoryDays, next.get().tone], [days, "warm"]);
    }
  });

  it("keeps nothing after the app closes when the setting is 0", () => {
    const { sessions, settings } = world();
    settings.patch({ keepHistoryDays: 0 });
    sessions.create({ origin: "desktop" });
    sessions.sweep();
    assert.equal(sessions.list().length, 1, "the open conversation stays");
    const next = world().sessions;
    next.sweep();
    assert.deepEqual(vault.list("sessions"), [], "after a crash, the next start removes it");
    next.create({ origin: "desktop" });
    next.dispose();
    assert.deepEqual(vault.list("sessions"), []);
  });

  it("gives copies, never its own objects", () => {
    const { sessions } = world();
    const { id } = sessions.create({ origin: "desktop" });
    const sent = message(id, { text: "one" });
    sessions.putMessage(sent);
    sent.text = "two";
    sessions.get(id).messages[0].text = "three";
    assert.equal(sessions.getMessage(sent.id).text, "one");
  });
});

const request = (sessionId, messageId = "m_a") => ({
  sessionId, messageId, actionType: "send_email", connectorId: "google_workspace",
  title: "t", summary: "s", targetDescription: "x", payloadPreview: "p", facts: [],
});

describe("approvals", () => {
  const make = () => {
    const { sessions } = world();
    const { id } = sessions.create({ origin: "desktop" });
    return { sessions, id, approvals: createApprovals({ sessions, bus }) };
  };

  it("serves once: yes, then done", async () => {
    const { sessions, id, approvals } = make();
    const { approval, decided } = approvals.ask(request(id));
    assert.throws(() => approvals.finish(approval.id, true), code("bad_request"));
    assert.throws(() => approvals.decide(approval.id, "yes"), code("bad_request"));
    assert.equal(approvals.decide(approval.id, true).status, "approved");
    assert.equal((await decided).status, "approved");
    assert.throws(() => approvals.decide(approval.id, true), code("bad_request"));
    assert.throws(() => approvals.decide("a_none", true), code("bad_request"));
    assert.equal(approvals.finish(approval.id, true, "Sent").status, "done");
    assert.throws(() => approvals.finish(approval.id, true), code("bad_request"));
    assert.equal(sessions.get(id).approvals[0].resultText, "Sent");
    assert.deepEqual(only("approval").map((event) => event.approval.status), ["pending", "approved", "done"]);
  });

  it("a no is final, and a failure is said", async () => {
    const { id, approvals } = make();
    const no = approvals.ask(request(id));
    assert.equal(approvals.decide(no.approval.id, false, "wrong address").resultText, "wrong address");
    assert.equal((await no.decided).status, "denied");
    assert.throws(() => approvals.finish(no.approval.id, true), code("bad_request"));
    const yes = approvals.ask(request(id));
    approvals.decide(yes.approval.id, true);
    assert.equal(approvals.finish(yes.approval.id, false).status, "failed");
  });

  it("expires after ten minutes, by the timer or by the clock", async () => {
    mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
    const { id, approvals } = make();
    const first = approvals.ask(request(id));
    mock.timers.tick(599_000);
    assert.equal(approvals.get(first.approval.id).status, "pending");
    mock.timers.tick(1_000);
    assert.equal((await first.decided).status, "expired");
    assert.equal(only("approval").at(-1).approval.status, "expired");
    assert.throws(() => approvals.decide(first.approval.id, true), code("bad_request"));
    const second = approvals.ask(request(id));
    // The computer slept: the clock moved, the timer did not.
    mock.timers.setTime(Date.now() + 1);
    const real = Date.now;
    const late = mock.method(Date, "now", () => real() + 700_000);
    assert.throws(() => approvals.decide(second.approval.id, true), code("bad_request"));
    late.mock.restore();
    assert.equal((await second.decided).status, "expired");
  });

  it("expires with its answer or its conversation", async () => {
    const { sessions, id, approvals } = make();
    const answer = message(id, { role: "assistant", status: "streaming" });
    sessions.putMessage(answer);
    const one = approvals.ask(request(id, answer.id));
    const two = approvals.ask(request(id));
    sessions.putMessage({ ...answer, status: "stopped" });
    assert.equal((await one.decided).status, "expired");
    assert.equal(approvals.get(two.approval.id).status, "pending");
    sessions.remove(id);
    assert.equal((await two.decided).status, "expired");
  });
});
