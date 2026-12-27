// Removing Cocoon: the app goes, and the content stays, leaves in 90 days, or leaves now. Nothing else, and never by surprise.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, it } from "node:test";
import { root } from "./_box.mjs";
import { load, repoRoot } from "./_dist.mjs";

const { contentStays, createRemoval } = await load("services/removal.js");
const posix = process.platform !== "win32";
const NOW = () => Math.floor(Date.now() / 1000);

let home, folder, state, did, refuses;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(fs.realpathSync(root), "it's a home & more "));
  folder = path.join(home, "Library", "Application Support", "@cocoon", "desktop");
  state = path.join(folder, "cocoon-state");
  for (const file of ["cocoon-state/vault/letter", "cocoon-state/models/weights.gguf", "Local Storage/drafts"]) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), "words");
  }
  fs.writeFileSync(path.join(home, "taxes.pdf"), "own");
  [did, refuses] = [[], ""];
});
const act = (name) => async (...what) => {
  did.push([name, ...what]);
  if (refuses && what.flat().join(" ").includes(refuses)) throw new Error("refused");
};
const computer = (more = {}) => ({
  platform: "darwin", program: "/Applications/Cocoon.app/Contents/MacOS/Cocoon", home, user: 501, folder,
  run: act("run"), leave: act("leave"), trash: act("trash"), ...more,
});
const agent = () => path.join(home, "Library", "LaunchAgents", "org.cocoonlab.cocoon.content.plist");
const words = () => fs.existsSync(path.join(state, "vault", "letter"));
const due = () => Number(fs.readFileSync(path.join(state, "removed"), "utf-8"));

/** What the system would run, run now; its « launchctl » only writes down what it is asked. */
function runLater(args, env = {}) {
  const bin = path.join(home, "bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "launchctl"), `#!/bin/sh\necho "$@" >> "${path.join(bin, "asked")}"\n`, { mode: 0o755 });
  const { status, stderr } = spawnSync("/bin/sh", args, { env: { ...process.env, ...env, PATH: `${bin}:/usr/bin:/bin` }, encoding: "utf-8", timeout: 20_000 });
  assert.deepEqual([status, stderr], [0, ""]);
  return fs.existsSync(path.join(bin, "asked")) ? fs.readFileSync(path.join(bin, "asked"), "utf-8").trim() : "";
}
/** The arguments that the agent file gives to `/bin/sh`, as the system reads them. */
function agentArgs() {
  const text = fs.readFileSync(agent(), "utf-8").match(/<array>(.*)<\/array>/s)[1];
  const all = [...text.matchAll(/<string>(.*?)<\/string>/gs)].map(([, one]) => one.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
  assert.equal(all.shift(), "/bin/sh");
  return all;
}

describe("removing Cocoon from its window", () => {
  it("is offered only where the app can be taken away", () => {
    assert.deepEqual(createRemoval(computer()).choices, ["keep", "days90", "delete"]);
    assert.deepEqual(createRemoval(computer({ platform: "linux", program: "/tmp/.mount/cocoon", appImage: "/home/a/Cocoon.AppImage" })).choices, ["keep", "delete"]);
    assert.equal(createRemoval(computer({ platform: "linux", program: "/opt/cocoon/cocoon" })), null);
    assert.equal(createRemoval(computer({ program: "/usr/local/bin/electron" })), null);
    assert.equal(createRemoval(computer({ platform: "win32", program: path.join(home, "Cocoon.exe") })), null, "without its uninstaller");
  });

  it("keeps everything but the assistant when the content stays", async () => {
    await createRemoval(computer()).begin("keep");
    assert.deepEqual(did, [["trash", path.resolve("/Applications/Cocoon.app")]]);
    assert.ok(words() && fs.existsSync(path.join(folder, "Local Storage", "drafts")));
    assert.ok(!fs.existsSync(path.join(state, "removed")) && !fs.existsSync(agent()));
    assert.ok(!fs.existsSync(path.join(state, "models")));
  });

  it("changes nothing when the system refuses", async () => {
    for (const [content, step] of [["keep", "Cocoon.app"], ["delete", "Cocoon.app"], ["days90", "Cocoon.app"], ["days90", "bootstrap"]]) {
      refuses = step;
      await assert.rejects(createRemoval(computer()).begin(content), /refused/);
      assert.ok(words() && fs.existsSync(path.join(state, "models", "weights.gguf")), content);
      assert.ok(!fs.existsSync(path.join(state, "removed")) && !fs.existsSync(agent()), `${content} ${step}`);
      if (step === "bootstrap") assert.ok(!did.some(([name]) => name === "trash"), "the app stays when its content cannot follow");
      did.length = 0;
    }
  });

  it("asked twice, does it once, and the first answer stands", async () => {
    const removal = createRemoval(computer());
    await Promise.all([removal.begin("delete"), removal.begin("keep")]);
    await removal.begin("delete");
    assert.deepEqual(did.map(([name]) => name), ["leave", "trash"]);
    assert.equal(due(), 0);
    refuses = "Cocoon.app";
    const again = createRemoval(computer());
    await assert.rejects(again.begin("keep"), /refused/);
    refuses = "";
    await again.begin("keep");
    assert.equal(did.at(-1)[0], "trash", "refused once, it can be asked again");
  });

  it("does not say that it failed once the app is gone", { skip: !posix || process.getuid() === 0 }, async (t) => {
    t.mock.method(console, "error", () => undefined);
    fs.chmodSync(path.join(state, "models"), 0o500);
    t.after(() => fs.chmodSync(path.join(state, "models"), 0o700));
    await createRemoval(computer()).begin("keep");
    assert.deepEqual(did.map(([name]) => name), ["trash"]);
    assert.ok(words());
  });

  it("leaves Windows to the uninstaller, with the answer given", async () => {
    fs.writeFileSync(path.join(home, "Uninstall Cocoon.exe"), "");
    const removal = createRemoval(computer({ platform: "win32", program: path.join(home, "Cocoon.exe") }));
    assert.deepEqual(removal.choices, ["keep", "days90", "delete"]);
    await removal.begin("days90");
    assert.deepEqual(did, [["leave", path.join(home, "Uninstall Cocoon.exe"), ["--content=days90"]]]);
    assert.ok(words());
    const script = fs.readFileSync(path.join(repoRoot, "packages/desktop/assets/installer/uninstall.nsh"), "utf-8");
    for (const content of removal.choices) assert.ok(script.includes(`"${content}"`), content);
  });
});

describe("the content that leaves", { skip: !posix }, () => {
  it("goes now, once Cocoon has quit, and takes nothing else along", async () => {
    // Its parent is the system, as that of an app: it is gone as soon as it ends. Its last act is to look at its content.
    const saw = path.join(home, "saw");
    const cocoon = execFileSync("/bin/sh", ["-c", '(sleep 1.5; cp "$1" "$2") >/dev/null 2>&1 & echo $!', "cocoon", path.join(state, "vault", "letter"), saw], { encoding: "utf-8" }).trim();
    await createRemoval(computer()).begin("delete");
    assert.equal(did.at(-1)[0], "trash", "all that can fail is done before the app goes");
    const [, command, args] = did[0];
    assert.equal(command, "/bin/sh");
    assert.equal(args.at(-1), String(process.pid));
    assert.ok(words(), "nothing leaves while the app still writes");
    assert.equal(runLater([...args.slice(0, -1), cocoon]), "", "there is no agent to take away");
    assert.ok(fs.existsSync(saw), "it waited for the end of the app");
    assert.ok(!fs.existsSync(folder));
    assert.ok(fs.existsSync(path.join(home, "taxes.pdf")) && fs.existsSync(path.dirname(path.dirname(folder))));
  });

  it("stays when the app could not go, also if Cocoon quits before the system has answered", async () => {
    refuses = "Cocoon.app";
    await assert.rejects(createRemoval(computer()).begin("delete"), /refused/);
    const gone = (args) => [...args.slice(0, -1), "99999999"];
    runLater(gone(did[0][2]));
    assert.ok(words(), "refused");
    void createRemoval(computer({ trash: () => new Promise(() => undefined) })).begin("delete");
    await new Promise((resolve) => setTimeout(resolve, 20));
    runLater(gone(did.at(-1)[2]));
    assert.ok(words(), "not answered yet");
    contentStays(state);
    assert.deepEqual(fs.readdirSync(state).sort(), ["models", "vault"]);
  });

  it("leaves nothing behind when something still writes a moment after the end", async () => {
    await createRemoval(computer()).begin("delete");
    const cache = path.join(folder, "Cache");
    execFileSync("/bin/sh", ["-c", `(i=0; while [ $i -lt 15 ]; do mkdir -p "$1"; : > "$1/$i"; i=$((i + 1)); sleep 0.1; done) >/dev/null 2>&1 &`, "writer", cache]);
    runLater([...did[0][2].slice(0, -1), "99999999"]);
    assert.ok(!fs.existsSync(folder));
  });

  it("goes after 90 days, not before, and the agent goes with it", async () => {
    await createRemoval(computer()).begin("days90");
    assert.deepEqual(did.map(([name, , args]) => [name, args?.[0]]), [["run", "bootout"], ["run", "bootstrap"], ["trash", undefined]]);
    assert.ok(Math.abs(due() - NOW() - 90 * 86_400) < 60);
    if (process.platform === "darwin") execFileSync("/usr/bin/plutil", ["-lint", agent()]);
    const args = agentArgs();
    runLater(args);
    assert.ok(words() && fs.existsSync(agent()), "the first day");
    fs.writeFileSync(path.join(state, "removed"), String(NOW() + 3600));
    runLater(args);
    assert.ok(words() && fs.existsSync(agent()), "an hour before");
    fs.writeFileSync(path.join(state, "removed"), String(NOW() - 1));
    assert.match(runLater(args), /^bootout gui\/\d+\/org\.cocoonlab\.cocoon\.content$/);
    assert.ok(!fs.existsSync(folder) && !fs.existsSync(agent()));
    assert.ok(fs.existsSync(path.join(home, "taxes.pdf")));
  });

  it("stays when Cocoon was opened again, or when the note cannot be read", async () => {
    for (const [name, change] of [["opened again", () => contentStays(state)], ["empty", () => fs.writeFileSync(path.join(state, "removed"), "")], ["not a date", () => fs.writeFileSync(path.join(state, "removed"), "12 of May")]]) {
      await createRemoval(computer()).begin("days90");
      change();
      assert.match(runLater(agentArgs()), /bootout/, name);
      assert.ok(words(), name);
      assert.ok(!fs.existsSync(agent()), name);
    }
    contentStays(state);
  });
});
