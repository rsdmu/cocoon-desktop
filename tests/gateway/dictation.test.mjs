// Speaking in place of typing: the sound, the words that come meanwhile, the program behind, and who may use it.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { load } from "./_dist.mjs";
import { ask, DESK, device, everything, fakes, freePort, listen, pause, PHONE, WEB } from "./_http.mjs";
import { makeVoice } from "./_voice.mjs";

const { cutIn, isSilent, samplesOf, wavOf } = await load("services/voice/sound.js");
const { createDictations } = await load("services/voice/dictation.js");
const { createHearing } = await load("services/voice/hearing.js");
const { createVoice } = await load("services/voice/index.js");
const { createGateway } = await load("gateway/server.js");
const { profileFor } = await import("../../packages/harness/dist/index.js");

const RATE = 16_000;
const refuses = (code) => (error) => error.code === code && Boolean(error.words.en && error.words.fr);

/* A made-up voice: each word is 0.6 s at a level of its own, so that a word cut in two, lost or said twice shows. */
const WORD = 0.6 * RATE;
const level = (word) => 2000 + word * 100;
function speech(count, { gap = 0.1, pauseEvery = 8, rest = 0.6, noise = 0 } = {}) {
  const pieces = [];
  const quiet = (seconds) => pieces.push(Int16Array.from({ length: seconds * RATE }, (_, i) => (i % 2 ? noise : -noise)));
  for (let word = 0; word < count; word += 1) {
    pieces.push(Int16Array.from({ length: WORD }, (_, i) => (i % 2 ? level(word) : -level(word))));
    quiet(pauseEvery && word % pauseEvery === pauseEvery - 1 ? rest : gap);
  }
  const all = new Int16Array(pieces.reduce((sum, one) => sum + one.length, 0));
  pieces.reduce((at, one) => (all.set(one, at), at + one.length), 0);
  return all;
}
/** What a perfect listener writes. « … » is a piece of a word. */
function heard(wav) {
  const samples = samplesOf(wav);
  const words = [];
  for (let at = 0; at < samples.length; ) {
    const loud = Math.abs(samples[at]);
    let end = at;
    while (end < samples.length && Math.abs(samples[end]) === loud) end += 1;
    if (loud >= 2000) words.push(end - at === WORD ? `w${(loud - 2000) / 100}` : "…");
    at = end;
  }
  return words.join(" ");
}
const words = (count, from = 0) => Array.from({ length: count }, (_, i) => `w${i + from}`).join(" ");
const parts = (samples, seconds = 2) => Array.from({ length: Math.ceil(samples.length / (seconds * RATE)) }, (_, i) => wavOf(samples.slice(i * seconds * RATE, (i + 1) * seconds * RATE)));
const silence = (seconds) => wavOf(new Int16Array(seconds * RATE));

async function say(dictations, id, samples) {
  const all = parts(samples);
  const answers = [];
  for (const [i, wav] of all.entries()) answers.push(await dictations.add(id, i, i === all.length - 1, wav));
  return answers;
}

describe("the sound", () => {
  it("is read in the one form that a window sends", () => {
    const wav = wavOf(Int16Array.of(1, -2, 32_767, -32_768));
    assert.deepEqual([...samplesOf(wav)], [1, -2, 32_767, -32_768]);
    assert.deepEqual([...samplesOf(wavOf(new Int16Array(0)))], []);
    const other = (at, value) => {
      const changed = Buffer.from(wav);
      changed.writeUInt16LE(value, at);
      return changed;
    };
    const wrong = { "another rate": other(24, 44_100), "two channels": other(22, 2), "8 bits": other(34, 8), compressed: other(20, 85), "cut short": wav.subarray(0, -2), "half a sample": wav.subarray(0, -1), empty: Buffer.alloc(0), words: Buffer.from("RIFF".padEnd(60, " ")) };
    for (const [name, bytes] of Object.entries(wrong)) assert.equal(samplesOf(bytes), null, name);
  });
  it("is silent when the microphone gives next to nothing, and never for a low voice", () => {
    assert.ok(isSilent(new Int16Array(RATE)));
    assert.ok(isSilent(speech(2).map((one) => Math.sign(one) * 8)));
    assert.ok(!isSilent(speech(2).map((one) => Math.sign(one) * 30)), "a very low voice");
    assert.ok(isSilent(speech(2).slice(0, 0.9 * RATE)), "too short to hold a word that can be told");
  });
  it("is cut in a pause, never in a word while there is one, and not before 8 seconds", () => {
    assert.equal(cutIn(speech(8)), 0, "short");
    for (const noise of [0, 90, 400]) {
      const long = speech(14, { noise });
      const cut = cutIn(long);
      assert.ok(cut > 4 * RATE && cut < long.length - RATE, `noise ${noise}: ${cut}`);
      assert.doesNotMatch(`${heard(wavOf(long.slice(0, cut)))} ${heard(wavOf(long.slice(cut)))}`, /…/, `noise ${noise}`);
    }
    const breathless = speech(60, { pauseEvery: 0, gap: 0 });
    assert.equal(cutIn(breathless.slice(0, 10 * RATE)), 0, "one waits for a pause");
    const cut = cutIn(breathless);
    assert.ok(cut > 4 * RATE && cut <= 10 * RATE, `then one no longer waits: ${cut}`);
    const stopped = new Int16Array(9.8 * RATE);
    stopped.set(breathless.slice(0, 9 * RATE));
    assert.equal(cutIn(stopped), 0, "a second at least stays after a cut: what is read alone must hold a word");
  });
});

describe("the words that come while one speaks", () => {
  it("are all there once, in order, and the sound is not read again from its start each time", async () => {
    let read = 0;
    let longest = 0;
    const dictations = createDictations(async (wav) => {
      const seconds = samplesOf(wav).length / RATE;
      read += seconds;
      longest = Math.max(longest, seconds);
      return ` ${heard(wav)}\n`;
    });
    const samples = speech(200);
    const answers = await say(dictations, "v_1", samples);
    assert.equal(answers.at(-1), words(200));
    assert.match(answers[0], /^w0 w1/);
    assert.ok(answers.every((text, i) => i === 0 || text.length >= answers[i - 1].length - 4), "the words only grow");
    assert.ok(longest <= 11, `${longest} s at once`);
    assert.ok(read < (samples.length / RATE) * 4, `${Math.round(read)} s read for ${Math.round(samples.length / RATE)}`);
  });
  it("a silence is not read, and ends with nothing", async () => {
    const dictations = createDictations(() => assert.fail("a silence was read"));
    assert.equal(await dictations.add("v_1", 0, false, silence(2)), "");
    assert.equal(await dictations.add("v_1", 1, true, wavOf(new Int16Array(0))), "");
  });
  it("a slow computer gives what it has, and everything at the end", async () => {
    const waiting = [];
    const dictations = createDictations((wav) => new Promise((done) => waiting.push(() => done(heard(wav)))));
    const [one, two, three] = parts(speech(8, { pauseEvery: 0 }));
    const whole = heard(wavOf(speech(8, { pauseEvery: 0 }).slice(0, 4 * RATE)));
    const started = Date.now();
    assert.equal(await dictations.add("v_1", 0, false, one), "");
    assert.ok(Date.now() - started < 4_000);
    const second = dictations.add("v_1", 1, false, two);
    waiting.shift()();
    assert.match(await second, /^w0 w1/);
    const end = dictations.add("v_1", 2, true, three);
    for (let i = 0; i < 4; i += 1) {
      waiting.shift()?.();
      await pause(20);
    }
    assert.equal(await end, words(8));

    // The last part comes while an older one is still being read: it is read too.
    await dictations.add("v_2", 0, false, one);
    const last = dictations.add("v_2", 1, true, two);
    for (let i = 0; i < 4; i += 1) {
      waiting.shift()?.();
      await pause(20);
    }
    assert.equal(await last, whole);
  });
  it("one voice at a time; a window that left does not hold the microphone", async () => {
    let now = 1_000_000;
    const dictations = createDictations(async (wav) => heard(wav), () => now);
    const [one, two] = parts(speech(4));
    for (let part = 0; part < 20; part += 1) {
      await dictations.add("v_1", part, false, one);
      now += 2_000;
    }
    await assert.rejects(dictations.add("v_2", 0, false, one), refuses("busy"));
    now += 31_000;
    assert.match(await dictations.add("v_2", 0, false, one), /^w0/);
    await assert.rejects(dictations.add("v_1", 20, false, two), refuses("not_found"));
    dictations.drop("v_1");
    await assert.rejects(dictations.add("v_3", 0, false, one), refuses("busy"));
    dictations.drop("v_2");
    assert.match(await dictations.add("v_3", 0, true, one), /^w0/);
    assert.match(await dictations.add("v_4", 0, false, one), /^w0/, "the end frees the place");
  });
  it("what comes out of order, is no sound, or is too long is refused", async () => {
    const dictations = createDictations(async () => "x");
    await assert.rejects(dictations.add("v_1", 0, false, Buffer.from("no sound")), refuses("bad_request"));
    await assert.rejects(dictations.add("v_1", 0, false, silence(5)), refuses("bad_request"));
    await assert.rejects(dictations.add("v_1", 3, false, silence(2)), refuses("not_found"));
    for (let part = 0; part < 151; part += 1) await dictations.add("v_1", part, false, silence(2));
    await assert.rejects(dictations.add("v_1", 151, false, silence(2)), refuses("too_large"));
  });
  it("given up: the reading stops, and the one who waits is told", async () => {
    let stopped = false;
    const dictations = createDictations((_wav, signal) => new Promise((_done, no) => signal.addEventListener("abort", () => (stopped = true, no(signal.reason)))));
    const waiting = dictations.add("v_1", 0, false, parts(speech(3))[0]);
    dictations.drop("v_1");
    await assert.rejects(waiting, refuses("not_found"));
    assert.ok(stopped);
  });
  it("a reading that fails is told once, and the next voice begins again", async () => {
    let broken = true;
    const dictations = createDictations(async (wav) => {
      if (broken) throw new Error("broken");
      return heard(wav);
    });
    const [one] = parts(speech(3));
    await assert.rejects(dictations.add("v_1", 0, false, one), /broken/);
    broken = false;
    assert.match(await dictations.add("v_2", 0, true, one), /^w0/);
  });
});

const isAlive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const until = async (check, what) => {
  for (let i = 0; i < 1500; i += 1) {
    if (await check()) return;
    await pause(10);
  }
  assert.fail(what);
};

/** A Cocoon with a voice, whose files wait beside it. */
function withVoice(t, change = (manifest) => manifest) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-voice-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { manifestPath, notes } = makeVoice(root, change);
  const events = [];
  const dir = path.join(root, "data");
  const voice = createVoice({ bus: { emit: (event) => events.push(event) }, dir, binDir: root, manifestPath });
  t.after(() => voice.dispose());
  const pids = () => (fs.existsSync(notes) ? fs.readFileSync(notes, "utf8").trim().split("\n").map((line) => Number(line.split(" ")[1])) : []);
  const ready = async () => {
    voice.prepare();
    await until(() => events.at(-1)?.progress === null || events.at(-1)?.progress.phase === "error", "the download never ended");
  };
  return { voice, events, dir, root, notes, pids, ready };
}
const [first, second] = parts(speech(5));
const said = `heard ${first.length - 44}`;

describe("the files and the program of the voice", () => {
  it("nothing of it shows while no program ships", (t) => {
    const none = createVoice({ bus: { emit: () => assert.fail("nothing to tell") }, dir: "/nowhere", binDir: "/nowhere", manifestPath: "/nowhere/voice.json" });
    assert.equal(none.status(), null);
    assert.throws(() => none.prepare(), refuses("unsupported"));
    assert.equal(withVoice(t, (manifest) => ({ ...manifest, program: "not-there" })).voice.status(), null);
  });
  it("the one that ships is the engine of the assistant, with files it does not have yet", (t) => {
    const binDir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-voice-"));
    t.after(() => fs.rmSync(binDir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(binDir, "llama-server"), "engine");
    const manifestPath = path.join(import.meta.dirname, "../../manifests/voice.v1.json");
    const voice = createVoice({ bus: { emit: () => assert.fail("nothing to tell") }, dir: path.join(binDir, "voice"), binDir, manifestPath });
    assert.deepEqual(voice.status(), { state: "missing", bytes: 473_022_432, keptBytes: 0 });
    const { args, files } = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    assert.deepEqual(args.filter((arg) => arg.startsWith("{")), files.map(({ role }) => `{${role}}`));
    assert.ok(args.includes("--offline"));
    assert.deepEqual(files.map(({ filename }) => profileFor(filename).family), ["unknown", "unknown"], "it is not taken for the assistant");
  });
  it("the files come after a yes, are told as they come, and are then there", async (t) => {
    const { voice, events, dir, ready } = withVoice(t);
    assert.deepEqual(voice.status(), { state: "missing", bytes: 19, keptBytes: 0 });
    await assert.rejects(voice.dictate("v_1", 0, true, first), refuses("model_missing"));
    const coming = ready();
    assert.equal(voice.status().state, "downloading");
    assert.throws(() => voice.prepare(), refuses("busy"));
    await coming;
    assert.deepEqual(voice.status(), { state: "ready", bytes: 19, keptBytes: 19 });
    assert.deepEqual(fs.readdirSync(dir).sort(), ["ears.gguf", "voice.gguf"]);
    assert.deepEqual([events[0].progress.phase, events.at(-2).progress.phase, events.at(-2).status.state], ["checking", "done", "ready"]);
    assert.ok(events.every(({ type, progress }) => type === "voice" && (!progress || (progress.totalBytes === 19 && progress.bytesDownloaded <= 19))));
  });
  it("a file that is not the one that was chosen is refused, and why is told", async (t) => {
    const { voice, events, ready } = withVoice(t, (manifest) => ({ ...manifest, files: manifest.files.map((file) => ({ ...file, sha256: "0".repeat(64) })) }));
    await ready();
    assert.equal(events.at(-1).progress.why, "damaged");
    assert.equal(voice.status().state, "missing");
  });
  it("too little room on the disk is told before anything comes", async (t) => {
    const { voice, events, ready } = withVoice(t, (manifest) => ({ ...manifest, files: [{ ...manifest.files[0], sizeBytes: 2 ** 52 }] }));
    await ready();
    assert.deepEqual([events.length, events.at(-1).progress.why, voice.status().state], [2, "space", "missing"]);
  });
  it("starts for the first word, with a key that only Cocoon knows, and writes no sound", async (t) => {
    const { voice, ready, pids, dir, notes } = withVoice(t);
    await ready();
    assert.deepEqual(pids(), []);
    assert.equal(await voice.dictate("v_1", 0, true, first), said);
    assert.equal(await voice.dictate("v_2", 0, true, second), `heard ${second.length - 44}`);
    assert.equal(pids().length, 1);
    assert.match(fs.readFileSync(notes, "utf8"), /GGUF voice/);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["ears.gguf", "engine-running.json", "voice.gguf"]);
    await voice.dispose();
    await until(() => !isAlive(pids()[0]), "the program outlived Cocoon");
    assert.ok(!fs.existsSync(path.join(dir, "engine-running.json")));
  });
  it("falls and is started again, once; then the person is told", async (t) => {
    const { voice, ready, pids, notes } = withVoice(t);
    await ready();
    await voice.dictate("v_1", 0, true, first);
    fs.writeFileSync(`${notes}.fall`, "");
    assert.equal(await voice.dictate("v_2", 0, true, first), said);
    assert.equal(pids().length, 2);
    fs.writeFileSync(`${notes}.refuse`, "");
    await assert.rejects(voice.dictate("v_3", 0, true, first), refuses("model_failed"));
    assert.equal(pids().length, 3, "one that refuses is started again too");
    fs.rmSync(`${notes}.refuse`);
    assert.equal(await voice.dictate("v_4", 0, true, first), said);
  });
  it("two first words at once start one program, which leaves when nobody speaks", async (t) => {
    const { root, notes, pids } = withVoice(t);
    const hearing = createHearing(() => ({ file: process.execPath, args: [path.join(import.meta.dirname, "_voice.mjs"), "-m", path.join(root, "voice.gguf"), "--notes", notes], keyName: "VOICE_KEY", stateDir: root, model: "m" }), 1_500);
    hearing.warm();
    const never = new AbortController().signal;
    assert.deepEqual(await Promise.all([hearing.read(first, never), hearing.read(first, never)]), [said, said]);
    const [pid] = pids();
    assert.equal(pids().length, 1);
    await until(() => !isAlive(pid), "it stayed");
    assert.equal(await hearing.read(first, never), said);
    await hearing.stop();
    await until(() => pids().every((one) => !isAlive(one)), "it stayed after the stop");
  });
  it("a program that cannot start fails at once, and one stopped while it starts is not waited for", async (t) => {
    const { root } = withVoice(t);
    const never = new AbortController().signal;
    const with_ = (file, args) => createHearing(() => ({ file, args, keyName: "VOICE_KEY", stateDir: root, model: "m" }));
    const started = Date.now();
    await assert.rejects(with_(process.execPath, ["-e", "process.exit(3)"]).read(first, never), refuses("model_failed"));
    await assert.rejects(with_(path.join(root, "nothing"), []).read(first, never), refuses("model_failed"));
    const slow = with_(process.execPath, ["-e", "setTimeout(() => 0, 60000)", "--"]);
    slow.warm();
    await pause(300);
    await slow.stop();
    assert.ok(Date.now() - started < 20_000);
  });
  it("deleted: the files go, the program too, and they can come again", async (t) => {
    const { voice, events, ready, pids, dir } = withVoice(t);
    await ready();
    await voice.dictate("v_1", 0, false, first);
    assert.deepEqual(await voice.remove(), { state: "missing", bytes: 19, keptBytes: 0 });
    assert.equal(events.at(-1).status.state, "missing");
    assert.ok(!fs.existsSync(dir));
    await until(() => pids().every((one) => !isAlive(one)), "the program stayed");
    await ready();
    assert.equal(voice.status().state, "ready");
  });
});

describe("who may speak", () => {
  const WORD = "word-token-0123456789abcdef";
  const status = { state: "ready", bytes: 19, keptBytes: 19 };
  const { services, calls, people } = fakes();
  let port, gateway, dir;
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-voice-page-"));
    for (const page of ["index.html", "word.html"]) fs.writeFileSync(path.join(dir, page), "<!doctype html>");
    people.set(WORD, device("d_word", "word", everything));
    gateway = createGateway(services, { rendererDir: dir, port: await freePort() });
    ({ port } = await gateway.start());
  });
  after(async () => {
    await gateway.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const speak = (target = "v_1?part=0&last=1", more = {}) => ask(port, "POST", `/api/voice/dictations/${target}`, { bytes: first, headers: { "Content-Type": "audio/wav" }, ...more });
  const microphone = async (page) => /microphone=\((\w*)\)/.exec((await ask(port, "GET", page, { token: null })).headers["permissions-policy"])[1];

  it("nobody while this Cocoon has no voice: the page may not even ask for the microphone", async () => {
    services.voice.status = () => null;
    assert.equal((await ask(port, "GET", "/api/state")).body.voice, undefined);
    for (const res of [await speak(), await ask(port, "GET", "/api/voice"), await ask(port, "POST", "/api/voice/prepare", { json: {} })]) assert.equal(res.body.error.code, "unsupported");
    assert.equal(await microphone("/"), "");
  });
  it("the windows of this computer, not Word nor a phone", async () => {
    services.voice.status = () => status;
    for (const token of [DESK, WEB]) {
      assert.deepEqual((await ask(port, "GET", "/api/state", { token })).body.voice, status);
      assert.deepEqual((await speak(undefined, { token })).body, { text: "Bonjour" });
    }
    assert.deepEqual([await microphone("/"), await microphone("/index.html"), await microphone("/word.html")], ["self", "self", ""]);
    for (const [token, code] of [[WORD, "unsupported"], [PHONE, "not_signed_in"]]) {
      const before = calls.length;
      const res = await speak(undefined, { token });
      assert.ok([code, "not_allowed"].includes(res.body.error.code), res.text);
      assert.ok(!calls.slice(before).some(([name]) => name.startsWith("voice.")), code);
      assert.equal((await ask(port, "GET", "/api/state", { token })).body.voice, undefined);
    }
  });
  it("passes on the sound with its place, and refuses what is not one", async () => {
    await speak("v_9?part=12");
    assert.deepEqual(calls.at(-1), ["voice.dictate", "v_9", 12, false, first]);
    await speak("v_9?part=13&last=1");
    assert.deepEqual(calls.at(-1).slice(0, 4), ["voice.dictate", "v_9", 13, true]);
    for (const target of ["v_1", "v_1?part=-1", "v_1?part=x", "v_1?part=1.5", "a%2Fb?part=0"]) assert.equal((await speak(target)).status, 400, target);
    assert.equal((await speak(undefined, { bytes: Buffer.alloc(300 * 1024) })).status, 413);
    assert.equal((await ask(port, "DELETE", "/api/voice/dictations/v_9")).status, 204);
    assert.deepEqual(calls.at(-1), ["voice.drop", "v_9"]);
    assert.equal((await ask(port, "POST", "/api/voice/prepare", { json: {} })).status, 202);
    assert.equal((await ask(port, "POST", "/api/voice/cancel", { json: {} })).status, 200);
    assert.equal((await ask(port, "DELETE", "/api/voice")).status, 200);
    assert.deepEqual(calls.slice(-3).map(([name]) => name), ["voice.prepare", "voice.cancel", "voice.remove"]);
  });
  it("what is told of the voice stays in those windows", async () => {
    const streams = await Promise.all([DESK, WORD, PHONE].map((token) => listen(port, token)));
    services.bus.emit({ type: "voice", status, progress: null });
    services.bus.emit({ type: "spoken", sessionId: "s_1", recordingId: "r_1", at: 0, lines: [] });
    services.bus.emit({ type: "model", status: {}, progress: null });
    const seen = await Promise.all(streams.map(async ({ events, until: when }) => (await when((event) => event.type === "model"), events.map(({ type }) => type).filter((type) => ["voice", "spoken"].includes(type)))));
    for (const { end } of streams) end();
    assert.deepEqual(seen, [["voice", "spoken"], [], []]);
  });
});
