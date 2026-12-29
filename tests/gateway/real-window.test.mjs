// The real window, with its own program: shut in a sandbox, it works, prints a PDF, and speaks to nothing but this computer.
// It opens on the screen, so it runs in the CI, or here with COCOON_REAL_WINDOW=1.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { root } from "./_box.mjs";
import { repoRoot } from "./_dist.mjs";
import { makeVoice } from "./_voice.mjs";

const require = createRequire(import.meta.url);
// The Linux of the CI has no screen.
const wanted = process.env.COCOON_REAL_WINDOW === "1" || (process.env.CI === "true" && process.platform !== "linux");
const folder = path.join(fs.realpathSync(root), "window");
const network = path.join(folder, "network.json");
const pause = (time) => new Promise((done) => setTimeout(done, time));

async function soon(look, what) {
  let why = "";
  for (const end = Date.now() + 90_000; Date.now() < end; await pause(100)) {
    try {
      const found = await look();
      if (found) return found;
    } catch (error) {
      why = error.message;
    }
  }
  throw new Error(`Never came: ${what}. ${why}`);
}

/** Runs a piece of code in the program of the window, where `electron` is at hand once it has begun, and gives what it says. */
async function inside(address) {
  const socket = new WebSocket(address);
  await new Promise((done) => (socket.onopen = done));
  const waiting = new Map();
  socket.onmessage = ({ data }) => waiting.get(JSON.parse(data).id)?.(JSON.parse(data).result);
  const run = async (code) => {
    const id = waiting.size + 1;
    const said = new Promise((done) => waiting.set(id, done));
    const expression = `(async (electron) => (${code}))(process.getBuiltinModule("module").createRequire(${JSON.stringify(network)})("electron"))`;
    socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    const { result, exceptionDetails } = await said;
    assert.ok(!exceptionDetails, JSON.stringify(exceptionDetails));
    return result.value;
  };
  return { run, leave: () => socket.close() };
}

describe("the real window", { skip: !wanted && "it opens on the screen", timeout: 240_000 }, () => {
  let app, main, leave;
  const page = (code) => main(`electron.BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(${JSON.stringify(code)}, true)`);
  const call = (method, address, body) => page(`fetch(${JSON.stringify(address)}, {
    method: "${method}", headers: { "Content-Type": "application/json", Authorization: "Bearer " + sessionStorage.getItem("cocoon.token") },
    body: ${body ? JSON.stringify(JSON.stringify(body)) : "undefined"},
  }).then((answer) => answer.json())`);

  before(async () => {
    fs.mkdirSync(folder, { recursive: true });
    const own = [`--user-data-dir=${path.join(folder, "profile")}`, "--use-mock-keychain", "--use-fake-device-for-media-stream", `--log-net-log=${network}`];
    app = spawn(require("electron"), ["--inspect=0", path.join(repoRoot, "packages", "desktop"), ...own], {
      env: { ...process.env, COCOON_DATA_DIR: path.join(folder, "data"), COCOON_MODEL: "scripted", COCOON_VOICE_MANIFEST: makeVoice(path.join(folder, "voice")).manifestPath },
      stdio: ["ignore", "ignore", "pipe"],
    });
    let said = "";
    app.stderr.on("data", (more) => (said += more));
    ({ run: main, leave } = await inside((await soon(() => /Debugger listening on (ws:\S+)/.exec(said), "the program"))[1]));
    await soon(() => main("electron.app.isReady() && electron.BrowserWindow.getAllWindows()[0]?.webContents.isLoading() === false"), "the window");
    await soon(() => page(`Boolean(sessionStorage.getItem("cocoon.token"))`), "its page");
  });

  after(async () => {
    if (app?.exitCode !== null) return;
    const gone = new Promise((done) => app.once("exit", done));
    app.kill("SIGKILL");
    await gone;
  });

  it("shuts its page in a sandbox, with nothing of the computer", async () => {
    const pages = await main(`electron.app.getAppMetrics().filter(({ type }) => type === "Tab").map(({ sandboxed }) => sandboxed)`);
    assert.ok(pages.length > 0 && pages.every(Boolean), String(pages));
    assert.deepEqual(await page(`["require", "process", "module", "Buffer"].filter((name) => name in window)`), []);
    assert.deepEqual(await page("Object.keys(cocoonHost).sort()"), ["onCommand", "pathForFile", "platform"]);
    const rights = await page(`Promise.all(["microphone", "camera", "geolocation", "notifications", "clipboard-read"].map(async (name) => (await navigator.permissions.query({ name })).state))`);
    assert.deepEqual([...new Set(rights)], ["denied"]);
  });

  it("opens the microphone, and never the camera, once the files of the voice are there", async () => {
    // The person's answer to the system, which must not be asked for a test.
    const answers = (yes) => main(`void (globalThis.asked = [], electron.systemPreferences.askForMediaAccess = async (what) => (globalThis.asked.push(what), ${yes}))`);
    await answers(true);
    const ownAnswer = "electron.systemPreferences.askForMediaAccess.toString().includes('globalThis.asked')";
    assert.equal(await main(ownAnswer), true);
    const open = (wanted) => page(`navigator.mediaDevices.getUserMedia(${JSON.stringify(wanted)}).then((stream) => stream.getTracks().map((track) => (track.stop(), track.kind)).join(), ({ name }) => name)`);
    const sound = { audio: true };
    assert.equal(await open(sound), "NotAllowedError", "before the files are there");
    await page(`fetch("/api/voice/prepare", { method: "POST", headers: { Authorization: "Bearer " + sessionStorage.getItem("cocoon.token") } }).then(({ status }) => status)`);
    await soon(async () => (await call("GET", "/api/voice")).state === "ready", "the files of the voice");
    assert.equal(await open(sound), "audio");
    for (const wanted of [{ video: true }, { audio: true, video: true }]) assert.equal(await open(wanted), "NotAllowedError", JSON.stringify(wanted));
    if (process.platform !== "darwin") return;
    assert.deepEqual(await main("globalThis.asked"), ["microphone"]);
    await answers(false);
    assert.equal(await open(sound), "NotAllowedError", "refused by the person");
  });

  it("stays on Cocoon", async () => {
    const home = await page("location.href");
    // « .invalid » is no one's address. It is not secure either: the browser of the person is not opened.
    const stopped = `new Promise((done) => { addEventListener("securitypolicyviolation", (event) => done(event.blockedURI)); fetch("http://cocoon.invalid/a").catch(() => {}); })`;
    assert.equal(await page(stopped), "http://cocoon.invalid/a");
    assert.equal(await page(`String(window.open("http://cocoon.invalid"))`), "null");
    await page(`void (location.href = "http://cocoon.invalid")`);
    await pause(500);
    assert.equal(await page("location.href"), home);
  });

  it("answers, and prints a text as a PDF", async () => {
    const { id } = await call("POST", "/api/sessions", {});
    await call("POST", `/api/sessions/${id}/messages`, { text: "What is a lease?" });
    const answer = await soon(async () => (await call("GET", `/api/sessions/${id}`)).messages.find(({ role, status }) => role === "assistant" && status === "done"), "the answer");
    assert.ok(answer.text);
    const doc = await call("POST", `/api/sessions/${id}/docs`, { kind: "text", title: "Letter" });
    await call("POST", `/api/docs/${doc.id}/ops`, { baseRevision: doc.revision, ops: [{ op: "insert_block", afterId: null, block: { id: "b1", type: "paragraph", runs: [{ text: "The lease ends in June." }] } }] });
    const { receipt } = await call("POST", `/api/docs/${doc.id}/save`, { format: "pdf", mode: "copy" });
    const printed = await call("POST", `/api/sessions/${id}/docs`, { path: receipt.targetPath });
    assert.match(printed.content.pages[0].text, /The lease ends in June\./);
    assert.equal(await main("electron.BrowserWindow.getAllWindows().length"), 1);
  });

  it("leaves when asked, and asked no other computer for anything", async () => {
    const gone = new Promise((done) => app.once("exit", done));
    await main("void setTimeout(() => electron.app.quit(), 200)");
    // Node waits for whoever looks inside before it ends.
    leave();
    assert.equal(await gone, 0);
    const { events } = JSON.parse(fs.readFileSync(network, "utf-8"));
    const asked = events.flatMap(({ params }) => (typeof params?.url === "string" ? [new URL(params.url)] : []));
    assert.ok(asked.length > 10, "The page itself was not seen");
    assert.deepEqual([...new Set(asked.map(({ hostname }) => hostname))], ["127.0.0.1"]);
  });
});
