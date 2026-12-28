// What one phone may take of the computer: enough for a day of work, and never the turn of the person at the computer.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import net from "node:net";
import { PassThrough } from "node:stream";
import { after, before, describe, it } from "node:test";
import { load } from "./_dist.mjs";
import { ask, DESK, fakes, freePort, ONE_DOC, pause, PHONE, WEB } from "./_http.mjs";

const { createGateway } = await load("gateway/server.js");
const { createPortions, PHONE_MOST } = await load("gateway/http/portions.js");
const { readUpload } = await load("gateway/http/body.js");

const MB = 1024 * 1024;
const phone = { id: "tel", kind: "phone" };
const never = () => new Promise(() => {});
const code = (wanted) => (error) => error.code === wanted && Boolean(error.words.en && error.words.fr);

describe("the portion of a phone", () => {
  it("has its own places for the files that come", async () => {
    const of = createPortions();
    for (let i = 0; i < 3; i += 1) void of(phone).file(1, never);
    await assert.rejects(of(phone).file(1, never), code("busy"));
    // The windows of the computer share theirs, and another phone has its own.
    for (const device of [{ id: "d", kind: "desktop" }, { id: "b", kind: "browser" }, { id: "w", kind: "word" }]) void of(device).file(150 * MB, never);
    await assert.rejects(of({ id: "e", kind: "desktop" }).file(1, never), code("busy"));
    assert.equal(await of({ ...phone, id: "other" }).file(1, async () => "kept"), "kept");
  });

  it("does not bring more than one large file at once", async () => {
    const own = createPortions()(phone);
    let end;
    const first = own.file(150 * MB, () => new Promise((resolve) => (end = resolve)));
    await assert.rejects(own.file(60 * MB, never), code("busy"));
    assert.equal(await own.file(50 * MB, async () => 1), 1);
    end();
    await first;
    assert.equal(await own.file(200 * MB, async () => 1), 1);
  });

  it("has an end, that a file which did not arrive does not bring closer", async () => {
    const own = createPortions()(phone);
    const lost = async () => { throw new Error("cut"); };
    for (let i = 0; i < 20; i += 1) await assert.rejects(own.file(200 * MB, lost), /cut/);
    let n = 0;
    for (; n < PHONE_MOST.bytes / (100 * MB); n += 1) await own.file(100 * MB, async () => 1);
    assert.equal(n, 5);
    await assert.rejects(own.file(1, never), code("too_large"));
    for (const [what, most] of [["doc", PHONE_MOST.docs], ["copy", PHONE_MOST.copies]]) {
      for (let i = 0; i < most; i += 1) own[what]();
      assert.throws(() => own[what](), code("not_allowed"));
    }
    const computer = createPortions()({ id: "d", kind: "desktop" });
    for (let i = 0; i < 500; i += 1) { computer.doc(); computer.copy(); await computer.file(200 * MB, async () => 1); }
  });

  it("makes one file at a time, in the order asked, and passes over who has left", async () => {
    const own = createPortions()(phone);
    const answers = Array.from({ length: 4 }, () => Object.assign(new EventEmitter(), { closed: false }));
    const order = [];
    const turns = answers.map((res, i) => own.turn(res).then(() => order.push(i), () => order.push(`left ${i}`)));
    await pause(5);
    assert.deepEqual(order, [0]);
    answers[1].closed = true;
    answers[0].emit("close");
    await pause(5);
    assert.deepEqual(order, [0, "left 1", 2]);
    answers[2].emit("close");
    await turns[3];
    answers[3].emit("close");
    await own.turn(answers[0]);
    for (let i = 0; i < 16; i += 1) void own.turn(new EventEmitter());
    await assert.rejects(own.turn(new EventEmitter()), code("busy"));
  });
});

describe("a file that comes too slowly", () => {
  const coming = () => Object.assign(new PassThrough(), { headers: {} });
  it("is let go, though it never stops", async () => {
    const req = coming();
    const drops = setInterval(() => req.write("a"), 5);
    await assert.rejects(readUpload(req, MB, 60), (error) => error.status === 408);
    clearInterval(drops);
  });
  it("is kept when it goes on well", async () => {
    const req = coming();
    const read = readUpload(req, 10 * MB, 60);
    for (let i = 0; i < 12; i += 1) {
      req.write(Buffer.alloc(300 * 1024));
      await pause(20);
    }
    req.end();
    assert.equal((await read).length, 12 * 300 * 1024);
  });
});

describe("a phone and the computer, on the gateway", () => {
  let gateway;
  let port;
  let work;
  const { services } = fakes();
  before(async () => {
    port = await freePort();
    services.docs.download = async () => {
      work.now += 1;
      work.most = Math.max(work.most, work.now);
      await pause(20);
      work.now -= 1;
      return { bytes: Buffer.from("x"), mime: "text/plain", fileName: "a.txt", warnings: [] };
    };
    gateway = createGateway(services, { rendererDir: "/none", port, onError: () => undefined });
    ({ port } = await gateway.start());
  });
  after(() => gateway.stop());

  it("leaves the computer its places while a phone holds its own", async () => {
    const held = Array.from({ length: 3 }, () => {
      const socket = net.connect(port, "127.0.0.1");
      socket.on("error", () => {});
      socket.write(`POST /api/uploads?name=a HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nAuthorization: Bearer ${PHONE}\r\nContent-Length: 1000\r\n\r\na`);
      return socket;
    });
    await pause(100);
    const add = (token) => ask(port, "POST", "/api/uploads?name=a.txt", { token, bytes: Buffer.from("hello") }).then(({ status }) => status);
    assert.deepEqual(await Promise.all([add(PHONE), add(DESK), add(WEB), add(ONE_DOC)]), [429, 200, 200, 200]);
    for (const socket of held) socket.destroy();
    await pause(100);
    assert.equal(await add(PHONE), 200);
  });

  it("makes the files of a phone one after the other, and those of the computer at once", async () => {
    const ways = (token) => Promise.all(Array.from({ length: 6 }, () => ask(port, "GET", "/api/docs/doc_1/download?format=txt", { token }).then(({ status }) => status)));
    work = { now: 0, most: 0 };
    assert.deepEqual([await ways(PHONE), work.most], [Array(6).fill(200), 1]);
    work = { now: 0, most: 0 };
    assert.deepEqual(await ways(DESK), Array(6).fill(200));
    assert.ok(work.most > 1);
  });

  it("counts the documents and the copies of a phone, and says where to go on", async () => {
    const make = (token) => ask(port, "POST", "/api/sessions/s_1/docs", { token, json: { kind: "text" } });
    const save = (token) => ask(port, "POST", "/api/docs/doc_1/save", { token, json: { format: "txt", mode: "copy" } });
    for (const [act, most] of [[make, PHONE_MOST.docs], [save, PHONE_MOST.copies]]) {
      for (let i = 0; i < most; i += 1) assert.equal((await act(PHONE)).status, 200);
      const { status, body } = await act(PHONE);
      assert.equal(status, 403);
      assert.match(body.error.message.en, /on the computer/);
      assert.equal((await act(DESK)).status, 200);
    }
  });
});
