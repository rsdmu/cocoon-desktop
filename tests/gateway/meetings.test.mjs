// A meeting: its sound goes to the disk as it comes, the words follow, and nothing that was said is lost or said twice.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { SOUND } from "../../packages/shared/dist/index.js";
import { load } from "./_dist.mjs";
import { ask, DESK, device, everything, fakes, freePort, pause, PHONE } from "./_http.mjs";
import { heard, parts, RATE, silence, speech, words } from "./_speech.mjs";
import { makeVoice } from "./_voice.mjs";

const { samplesOf } = await load("services/voice/sound.js");
const { createRecordings } = await load("services/voice/recordings.js");
const { createVoice } = await load("services/voice/index.js");
const { watchMeeting } = await load("services/voice/watch.js");
const { createBus } = await load("gateway/bus.js");
const { createVault } = await load("gateway/vault.js");
const { createFileKeeper } = await load("gateway/keeper.js");
const { createSessions } = await load("gateway/sessions.js");
const { createGateway } = await load("gateway/server.js");
const refuses = (code) => (error) => error.code === code && Boolean(error.words.en && error.words.fr);

/* On the disk a level is a little off: those of these words are far enough apart. */
const loud = (word) => Math.round(1100 * 1.08 ** word);
const wordOf = (level) => Math.round(Math.log(level / 1100) / Math.log(1.08));
const talk = (count, more) => speech(count, { ...more, loud });
const listener = async (wav) => heard(wav, wordOf);

let root, bus, events, vault, open;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-meeting-"));
  bus = createBus();
  events = [];
  bus.on((event) => events.push(event));
  open = [];
});
afterEach(() => {
  for (const one of open) one.dispose();
  fs.rmSync(root, { recursive: true, force: true });
});
/** Cocoon, begun again on the same disk each time. */
function start(more = {}) {
  vault = createVault({ dir: path.join(root, "vault"), keeper: createFileKeeper(root) });
  const sessions = { get: (id) => (id.startsWith("s_") ? {} : assert.fail("no such conversation")), used: () => undefined };
  const made = createRecordings({ vault, bus, sessions, read: listener, tellApart: async () => [], assertFree: () => undefined, onOpen: () => undefined, hasRoom: () => true, ...more });
  open.push(made);
  return made.port;
}
const until = async (check, what) => {
  for (let i = 0; i < 800; i += 1) {
    if (check()) return;
    await pause(10);
  }
  assert.fail(what);
};
const tenSeconds = (samples) => parts(samples, SOUND.meetingPart);
const said = (port, id) => port.lines(id, 0).lines.map(({ text }) => text).join(" ");
const settled = (port, id, state = "ready") => until(() => port.get(id).state === state, `never ${state}: ${port.get(id).state}`);
const filesOf = (dir = root) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => path.join(one.parentPath, one.name));

describe("a meeting", () => {
  it("is written as it is said, whole, in order, with its times", async () => {
    const port = start();
    const { id, state, parts: next } = port.begin("s_1", "Budget");
    assert.deepEqual([state, next, events.at(-1).recording.title], ["recording", 0, "Budget"]);
    const samples = talk(40);
    for (const [part, wav] of tenSeconds(samples).entries()) {
      assert.equal(port.add(id, part, wav).parts, part + 1);
      await pause(20);
    }
    assert.match(said(port, id), /^w0 w1/, "the words come before the end");
    assert.equal(port.finish(id).state, "reading");
    await settled(port, id);
    assert.equal(said(port, id), words(40));
    const { seconds, bytes, lines, reason } = port.get(id);
    assert.deepEqual([seconds, bytes, reason], [Math.round((samples.length / RATE) * 10) / 10, samples.length * 2, undefined]);
    const all = port.lines(id, 0);
    assert.deepEqual([all.total, all.lines.length], [lines, lines]);
    all.lines.forEach((line, i) => assert.ok(line.to > line.from && line.from >= (all.lines[i - 1]?.to ?? 0) && line.to <= seconds + 0.1, JSON.stringify(line)));
    const told = events.filter(({ type }) => type === "spoken");
    assert.deepEqual(told.map(({ at }) => at), all.lines.map((_, i) => i));
    assert.deepEqual(told.flatMap((one) => one.lines), all.lines);
    assert.deepEqual(port.lines(id, lines - 1).lines, all.lines.slice(-1));
  });

  it("a pause ends a line; what was said before it is written without waiting, and it goes on after", async () => {
    const port = start();
    const { id } = port.begin("s_1", "");
    const [before, after] = [talk(5), talk(6)];
    port.add(id, 0, tenSeconds(before)[0]);
    await pause(30);
    assert.equal(port.lines(id, 0).total, 0, "too short to be cut while one speaks");
    assert.deepEqual([port.pause(id).state, port.get(id).reason], ["paused", undefined]);
    await until(() => said(port, id) === words(5), "the words before the pause");
    assert.throws(() => port.add(id, 1, tenSeconds(after)[0]), refuses("bad_request"));
    assert.equal(port.pause(id).state, "paused");
    assert.equal(port.resume(id).state, "recording");
    port.add(id, 1, tenSeconds(after)[0]);
    port.finish(id);
    await settled(port, id);
    assert.equal(said(port, id), `${words(5)} ${words(6)}`);
    assert.throws(() => port.resume(id), refuses("bad_request"));
    assert.equal(port.finish(id).state, "ready");
  });

  it("the same part again changes nothing; a hole, or what is no sound, is refused", () => {
    const port = start();
    const { id } = port.begin("s_1", "");
    const [one, two] = tenSeconds(talk(28));
    port.add(id, 0, one);
    const count = events.length;
    assert.deepEqual(port.add(id, 0, two), port.get(id));
    assert.equal(events.length, count);
    assert.deepEqual([...samplesOf(port.sound(id, 0, 1)).slice(0, 3)].map(Math.abs).map(wordOf), [0, 0, 0], "the first one stays");
    for (const [part, wav] of [[2, two], [1, Buffer.from("RIFF")], [1, silence(13)]]) assert.throws(() => port.add(id, part, wav), refuses("bad_request"));
    assert.equal(port.add(id, 1, two).parts, 2);
    for (const call of [() => port.get("r_no"), () => port.add("r_no", 0, one), () => port.lines("r_no", 0), () => port.remove("r_no")]) assert.throws(call, refuses("not_found"));
  });

  it("each line has the voice that speaks most in it, once the meeting is over", async () => {
    let asked = 0;
    const turns = [{ from: 0, to: 9, speaker: 2 }, { from: 8, to: 20.5, speaker: 1 }, { from: 20.5, to: 21, speaker: 3 }, { from: 21, to: 24, speaker: 2 }];
    const samples = talk(40);
    const port = start({
      async tellApart(total, sound) {
        asked += 1;
        assert.equal(total, samples.length);
        assert.deepEqual(sound(9.5 * RATE, 10.5 * RATE), samples.slice(9.5 * RATE, 10.5 * RATE), "across two parts");
        return turns;
      },
    });
    const { id } = port.begin("s_1", "");
    for (const [part, wav] of tenSeconds(samples).entries()) port.add(id, part, wav);
    await until(() => port.lines(id, 0).total > 1, "some lines");
    assert.deepEqual([asked, port.get(id).speakers], [0, 0], "not while one records");
    port.finish(id);
    await settled(port, id);
    const { lines } = port.lines(id, 0);
    assert.equal(said(port, id), words(40));
    assert.deepEqual([asked, port.get(id).speakers, lines[0].speaker], [1, 2, 1], "numbered as they come; one that holds no line has no number");
    assert.ok(lines.some(({ speaker }) => !speaker), "nobody was told in the last line");
    for (const { from, to, speaker } of lines) {
      const most = turns.map((turn) => [Math.min(to, turn.to) - Math.max(from, turn.from), turn.speaker]).filter(([share]) => share > 0).sort((a, b) => b[0] - a[0])[0]?.[1];
      assert.equal(speaker, { 2: 1, 1: 2, undefined: undefined }[most], `${from}-${to}`);
    }
    assert.deepEqual(start().get(id).speakers, 2, "kept");
  });

  it("keeps its words when the voices cannot be told apart, and tries again after a restart", async () => {
    const failing = start({ tellApart: async () => { throw new Error("a file is damaged"); } });
    const record = async (port, count) => {
      const { id } = port.begin("s_1", "");
      port.add(id, 0, tenSeconds(talk(count))[0]);
      port.finish(id);
      return id;
    };
    const first = await record(failing, 5);
    await settled(failing, first);
    assert.deepEqual([said(failing, first), failing.get(first).speakers, failing.get(first).reason], [words(5), 0, undefined]);

    const slow = start({ tellApart: (_total, _sound, signal) => new Promise((_done, fail) => signal.addEventListener("abort", () => fail(new Error("gone")))) });
    const second = await record(slow, 5);
    await until(() => said(slow, second) === words(5), "the words");
    assert.equal(slow.get(second).state, "reading");
    open.at(-1).dispose();
    await pause(20);
    const after = start({ tellApart: async () => [{ from: 0, to: 5, speaker: 1 }] });
    assert.equal(after.get(second).state, "reading");
    after.of("s_1");
    await settled(after, second);
    assert.deepEqual([said(after, second), after.get(second).speakers], [words(5), 1]);
  });

  it("a silence is not read", async () => {
    const port = start({ read: () => assert.fail("a silence was read"), tellApart: () => assert.fail("nobody spoke") });
    const { id } = port.begin("s_1", "");
    for (let part = 0; part < 3; part += 1) port.add(id, part, silence(10));
    port.finish(id);
    await settled(port, id);
    assert.deepEqual([port.lines(id, 0).total, port.get(id).seconds], [0, 30]);
  });

  it("a slow computer, or a reading that fails, never holds the microphone, and loses no word", async () => {
    let answer = () => new Promise(() => undefined);
    const port = start({ read: (wav) => answer(wav) });
    const { id } = port.begin("s_1", "");
    const all = tenSeconds(talk(40));
    port.add(id, 0, all[0]);
    port.add(id, 1, all[1]);
    assert.equal(port.get(id).state, "recording");
    port.remove(id);

    let asked = 0;
    answer = async () => { asked += 1; throw new Error("the program fell"); };
    const again = port.begin("s_1", "").id;
    for (const [part, wav] of all.entries()) {
      port.add(again, part, wav);
      await pause(10);
      assert.equal(port.get(again).state, "recording");
    }
    assert.ok(asked >= 2, "tried again with the next part");
    port.finish(again);
    await settled(port, again, "failed");
    assert.equal(port.get(again).reason, "engine");
    answer = listener;
    assert.deepEqual([port.finish(again).state, port.get(again).reason], ["reading", undefined]);
    await settled(port, again);
    assert.equal(said(port, again), words(40));
  });

  it("Cocoon ended meanwhile: the sound is there, and it goes on from the next part", async () => {
    const all = tenSeconds(talk(40));
    let port = start({ read: () => new Promise(() => undefined) });
    const { id } = port.begin("s_1", "Budget");
    port.add(id, 0, all[0]);
    port.add(id, 1, all[1]);
    open.pop().dispose();

    port = start();
    const [found] = port.of("s_1");
    assert.deepEqual([found.id, found.state, found.reason, found.parts, found.title], [id, "paused", "microphone", 2, "Budget"]);
    port.resume(id);
    all.slice(2).forEach((wav, i) => port.add(id, i + 2, wav));
    await until(() => port.get(id).lines > 1, "nothing was read");
    const before = port.get(id).lines;
    // Ended again, in the middle of the last reading.
    port.finish(id);
    open.pop().dispose();

    port = start();
    assert.equal(port.get(id).state, "reading");
    assert.ok(port.get(id).lines >= before);
    assert.deepEqual(port.of("s_2"), []);
    assert.equal(port.of("s_1").length, 1);
    await settled(port, id);
    assert.equal(said(port, id), words(40));
  });

  it("no sound for a while: it is put on hold, and why is told", async () => {
    const port = start({ leftMs: 60 });
    const { id } = port.begin("s_1", "");
    port.add(id, 0, silence(1));
    await settled(port, id, "paused");
    assert.equal(port.get(id).reason, "microphone");
    assert.equal(events.at(-1).recording.reason, "microphone");
    port.resume(id);
    port.pause(id);
    await pause(100);
    assert.equal(port.get(id).reason, undefined, "a person's own pause stays theirs");
  });

  it("a full disk: the part is refused, what came is kept, and it goes on once there is room", async () => {
    let room = true;
    const port = start({ hasRoom: () => room });
    const { id } = port.begin("s_1", "");
    const all = tenSeconds(talk(20));
    port.add(id, 0, all[0]);
    room = false;
    assert.throws(() => port.add(id, 1, all[1]), refuses("internal"));
    assert.deepEqual([port.get(id).state, port.get(id).reason, port.get(id).parts], ["paused", "space", 1]);
    assert.throws(() => port.resume(id), refuses("internal"));
    assert.throws(() => port.begin("s_1", ""), refuses("internal"));
    room = true;
    port.resume(id);
    port.add(id, 1, all[1]);
    port.finish(id);
    await settled(port, id);
    // The pause cut the sound where the first part ended: a word may be in two there, and no other.
    assert.equal(said(port, id).split(" ").filter((one) => one !== "…").length >= 19, true);
  });

  it("one microphone; and four hours are the end of a meeting", async () => {
    const port = start();
    const first = port.begin("s_1", "");
    assert.throws(() => port.begin("s_2", ""), refuses("busy"));
    port.pause(first.id);
    const second = port.begin("s_2", "");
    assert.throws(() => port.resume(first.id), refuses("busy"));
    const { longestMeeting } = SOUND;
    try {
      SOUND.longestMeeting = 15;
      port.add(second.id, 0, silence(10));
      assert.throws(() => port.add(second.id, 1, silence(10)), refuses("too_large"));
    } finally {
      SOUND.longestMeeting = longestMeeting;
    }
    await settled(port, second.id);
    assert.equal(port.get(second.id).seconds, 10);
  });

  it("the person names it and the voices, and writes notes at their second", () => {
    const port = start();
    const { id } = port.begin("s_1", "");
    port.add(id, 0, silence(10));
    assert.deepEqual(port.patch(id, { title: "Budget", names: { 1: "Anne", 2: "Luc" } }).names, { 1: "Anne", 2: "Luc" });
    assert.deepEqual([port.patch(id, { names: { 1: "" } }).names, port.get(id).title], [{ 2: "Luc" }, "Budget"]);
    const [{ at, text }] = port.type(id, "Ask Luc").typed;
    assert.ok(at >= 10 && at < 12 && text === "Ask Luc", String(at));
  });

  it("one can hear a moment again; the sound can go alone, and the words stay", async () => {
    const port = start();
    const { id } = port.begin("s_1", "");
    tenSeconds(talk(40)).forEach((wav, part) => port.add(id, part, wav));
    // Across two parts: words 13 to 15 stand there, after one long pause.
    const from = 13 * 0.7 + 0.5;
    assert.equal(heard(port.sound(id, from, from + 2.1), wordOf), "w13 w14 w15");
    assert.equal(samplesOf(port.sound(id, 0, 99_999)).length, Math.min(600 * RATE, port.get(id).bytes / 2));
    assert.equal(samplesOf(port.sound(id, 5_000, 5_001)).length, 0);
    assert.throws(() => port.dropSound(id), refuses("bad_request"), "not while it is read");
    port.finish(id);
    await settled(port, id);
    assert.ok(filesOf().filter((file) => file.includes("recording-sound")).length > 2);
    assert.equal(port.dropSound(id).bytes, 0);
    assert.equal(filesOf().filter((file) => file.includes("recording-sound")).length, 0);
    assert.throws(() => port.sound(id, 0, 1), refuses("not_found"));
    assert.equal(said(port, id), words(40));
  });

  it("stands sealed on the disk, and goes with its conversation, whatever it is doing", async () => {
    const port = start();
    const { id } = port.begin("s_1", "Secret budget");
    const other = () => port.of("s_2").length;
    tenSeconds(talk(20)).forEach((wav, part) => port.add(id, part, wav));
    await until(() => port.get(id).lines > 0, "nothing was read");
    port.pause(id);
    port.begin("s_2", "");
    for (const file of filesOf()) assert.doesNotMatch(fs.readFileSync(file, "latin1"), /budget|w1 w2|RIFF/, file);
    const kept = filesOf().filter((file) => file.includes("recording")).length;
    bus.emit({ type: "session_deleted", sessionId: "s_1" });
    assert.deepEqual([port.of("s_1"), other()], [[], 1]);
    assert.deepEqual(events.at(-1), { type: "recording_deleted", sessionId: "s_1", recordingId: id });
    await pause(50);
    assert.deepEqual([kept, filesOf().filter((file) => file.includes("recording")).length], [5, 1], "only the other meeting is left");
  });

  it("keeps its conversation as a message does: one that is old is not swept while a meeting is recorded, typed in or named", () => {
    const day = 86_400_000;
    mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
    try {
      const own = createVault({ dir: path.join(root, "vault"), keeper: createFileKeeper(root) });
      const sessions = createSessions({ vault: own, bus, settings: { get: () => ({ keepHistoryDays: 30 }) }, docSummary: () => null, dropDoc: () => undefined });
      const port = start({ sessions });
      const { id: sessionId } = sessions.create({ origin: "desktop" });
      const { id } = port.begin(sessionId, "Board");
      for (const act of [() => port.pause(id), () => port.resume(id), () => port.add(id, 0, tenSeconds(talk(5))[0]), () => port.type(id, "ask the city"), () => port.patch(id, { names: { 1: "Ada" } }), () => port.finish(id)]) {
        mock.timers.tick(29 * day);
        act();
        mock.timers.tick(2 * day);
        sessions.sweep();
        assert.equal(port.of(sessionId).length, 1, String(act));
      }
      mock.timers.tick(31 * day);
      sessions.sweep();
      assert.deepEqual([port.of(sessionId), filesOf().filter((file) => file.includes("recording"))], [[], []], "left for 31 days, it goes with its sound");
    } finally {
      mock.timers.reset();
    }
  });

  it("deleted while a file of it is held: it is gone for the person, and the next start deletes the rest", async () => {
    const port = start();
    const { id } = port.begin("s_1", "Secret budget");
    tenSeconds(talk(28)).forEach((wav, part) => port.add(id, part, wav));
    port.finish(id);
    await settled(port, id);
    const { remove } = vault;
    let held = 0;
    vault.remove = (name) => (name.endsWith("-1") ? assert.fail(`busy ${(held += 1)}`) : remove(name));
    const log = mock.method(console, "error", () => undefined);
    bus.emit({ type: "session_deleted", sessionId: "s_1" });
    log.mock.restore();
    assert.equal(held, 1);
    assert.deepEqual([port.of("s_1"), events.at(-1).type], [[], "recording_deleted"]);
    assert.ok(filesOf().some((file) => file.includes("recording")));
    assert.deepEqual(start().of("s_1"), []);
    assert.deepEqual(filesOf().filter((file) => file.includes("recording")), []);
  });
});

describe("the computer, while a meeting is recorded", () => {
  const sleeps = () => {
    const told = [];
    return { told, watch: watchMeeting(bus, (live) => told.push(live)) };
  };

  it("stays awake from its beginning to its pause, its end or its deletion, and not for one that is read again", async () => {
    const port = start({ leftMs: 1500 });
    const { told, watch } = sleeps();
    const { id } = port.begin("s_1", "Budget");
    port.add(id, 0, tenSeconds(talk(12))[0]);
    port.type(id, "a note");
    assert.deepEqual([told, watch.isLive()], [[true], true], "said once");
    port.pause(id);
    port.type(id, "another");
    assert.deepEqual([told, watch.isLive()], [[true, false], false]);
    port.resume(id);
    await until(() => told.length === 4, "a window that is gone: nothing is heard any more, and the computer may sleep");
    port.resume(id);
    port.finish(id);
    const other = port.begin("s_2", "Roof");
    await settled(port, id);
    assert.equal(watch.isLive(), true, "the one before is read to its end meanwhile");
    port.remove(other.id);
    assert.deepEqual(told, [true, false, true, false, true, false, true, false]);
  });

  it("says when it is over, and does not make anyone wait longer than asked", async () => {
    const port = start();
    const { watch } = sleeps();
    await watch.over(60_000);
    const { id } = port.begin("s_1", "Budget");
    let ended = false;
    const over = watch.over(60_000).then(() => (ended = true));
    await watch.over(20);
    assert.equal(ended, false);
    port.pause(id);
    await over;
  });
});

describe("a meeting and the rest of the voice", () => {
  it("needs the files of the voice, shares its program and its microphone, and outlives it", async () => {
    const { manifestPath, notes } = makeVoice(root);
    const made = () => {
      const voice = createVoice({ bus, vault: createVault({ dir: path.join(root, "vault"), keeper: createFileKeeper(root) }), sessions: { get: () => ({}), used: () => undefined }, dir: path.join(root, "voice"), binDir: root, manifestPath, onMeeting: () => (rested += 1) });
      open.push(voice);
      return voice;
    };
    let rested = 0;
    let voice = made();
    assert.throws(() => voice.recordings.begin("s_1", ""), refuses("model_missing"));
    voice.prepare();
    await until(() => voice.status().state === "ready", "the files never came");
    const [part] = parts(speech(2));
    await voice.dictate("v_1", 0, false, part);
    assert.throws(() => voice.recordings.begin("s_1", ""), refuses("busy"));
    voice.drop("v_1");
    const { id } = voice.recordings.begin("s_1", "");
    await assert.rejects(voice.dictate("v_2", 0, true, part), refuses("busy"));
    assert.equal(rested, 1, "the assistant gives its memory back");
    voice.recordings.add(id, 0, tenSeconds(talk(20))[0]);
    voice.recordings.pause(id);
    await until(() => voice.recordings.lines(id, 0).lines.at(-1)?.to >= 10, "nothing was read");
    assert.match(said(voice.recordings, id), /^heard \d+/);
    const { lines } = voice.recordings.get(id);
    await voice.dictate("v_2", 0, true, part);
    assert.equal(fs.readFileSync(notes, "utf8").trim().split("\n").length, 1, "one program");
    await voice.remove();
    assert.throws(() => voice.recordings.resume(id), refuses("model_missing"));
    await voice.dispose();
    voice = made();
    assert.equal(voice.recordings.of("s_1")[0].lines, lines);
  });
});

describe("the addresses of a meeting", () => {
  it("are for the windows of this computer, and refuse what is not asked for", async () => {
    const WORD = "word-token-0123456789abcdef";
    const { services, calls, people } = fakes();
    people.set(WORD, device("d_word", "word", everything));
    services.voice.status = () => ({ state: "ready", bytes: 1, keptBytes: 1, meetings: true });
    const page = path.join(root, "page");
    fs.mkdirSync(page);
    fs.writeFileSync(path.join(page, "index.html"), "<!doctype html>");
    const gateway = createGateway(services, { rendererDir: page, port: await freePort() });
    const { port } = await gateway.start();
    try {
      const call = async (method, target, more) => {
        const before = calls.length;
        const { status, body } = await ask(port, method, target, more);
        return [status, calls.slice(before).filter(([name]) => name.startsWith("recordings.")).map(([name, ...args]) => [name.slice(11), ...args]), body];
      };
      const wav = silence(1);
      for (const [method, target, more, ...called] of [
        ["GET", "/api/sessions/s_1/recordings", {}, "of", "s_1"],
        ["POST", "/api/sessions/s_1/recordings", { json: { title: " Budget\u202e " } }, "begin", "s_1", "Budget"],
        ["POST", "/api/sessions/s_1/recordings", { json: { title: "" } }, "begin", "s_1", ""],
        ["GET", "/api/recordings/r_1", {}, "get", "r_1"],
        ["PATCH", "/api/recordings/r_1", { json: { names: { 1: "Anne", 2: " " } } }, "patch", "r_1", { names: { 1: "Anne", 2: "" } }],
        ["PATCH", "/api/recordings/r_1", { json: { title: "T" } }, "patch", "r_1", { title: "T" }],
        ["DELETE", "/api/recordings/r_1", {}, "remove", "r_1"],
        ["POST", "/api/recordings/r_1/sound?part=1439", { bytes: wav }, "add", "r_1", 1439, wav],
        ["GET", "/api/recordings/r_1/sound?from=0&to=12.5", {}, "sound", "r_1", 0, 12.5],
        ["DELETE", "/api/recordings/r_1/sound", {}, "dropSound", "r_1"],
        ["GET", "/api/recordings/r_1/lines?from=500", {}, "lines", "r_1", 500],
        ["POST", "/api/recordings/r_1/typed", { json: { text: "Ask Luc" } }, "type", "r_1", "Ask Luc"],
        ...["pause", "resume", "finish"].map((to) => ["POST", `/api/recordings/r_1/${to}`, { json: {} }, to, "r_1"]),
      ]) {
        const [status, made] = await call(method, target, { token: DESK, ...more });
        assert.ok(status < 300, `${method} ${target}: ${status}`);
        assert.deepEqual(made, [called], `${method} ${target}`);
        for (const token of [WORD, PHONE]) {
          const [refused, none] = await call(method, target, { ...more, token });
          assert.ok(refused >= 400 && none.length === 0, `${method} ${target} for ${token}: ${refused}`);
        }
      }
      for (const [method, target, more] of [
        ["GET", "/api/recordings/r_1/sound?from=5&to=5"], ["GET", "/api/recordings/r_1/sound?from=-1&to=5"], ["GET", "/api/recordings/r_1/lines"], ["POST", "/api/recordings/r_1/sound", { bytes: wav }],
        ["PATCH", "/api/recordings/r_1", { json: { names: { 0: "Anne" } } }], ["PATCH", "/api/recordings/r_1", { json: { names: { __proto__x: "Anne" } } }], ["PATCH", "/api/recordings/r_1", { json: { names: { 1: 2 } } }],
        ["POST", "/api/recordings/r_1/typed", { json: { text: "" } }], ["POST", "/api/recordings/r_1/typed", { json: { text: "x".repeat(4001) } }], ["POST", "/api/sessions/s_1/recordings", { json: {} }],
      ]) assert.deepEqual((await call(method, target, more)).slice(0, 2), [400, []], `${method} ${target}`);
      assert.equal((await call("POST", "/api/recordings/r_1/sound?part=0", { bytes: Buffer.alloc(600 * 1024) }))[0], 413);
    } finally {
      await gateway.stop();
    }
  });
});
