import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { load } from "./_dist.mjs";

const { createDevices } = await load("gateway/devices.js");
const { createTls } = await load("gateway/tls.js");
const { createAuthority, createLeaf, isPrivateAddress } = await load("gateway/x509.js");
const { hasAddress, pickLanAddress } = await load("gateway/network.js");
const { createVault } = await load("gateway/vault.js");
const { createFileKeeper } = await load("gateway/keeper.js");
const { createBus } = await load("gateway/bus.js");

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const folders = [];
const folder = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-devices-"));
  folders.push(dir);
  return dir;
};
after(() => folders.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const newVault = (dir = folder()) => createVault({ dir: path.join(dir, "vault"), keeper: createFileKeeper(dir) });
const code = (expected) => (error) => error.code === expected && Boolean(error.words.en && error.words.fr);
const settle = () => new Promise((resolve) => setImmediate(resolve));

function setup(options = {}) {
  const clock = options.clock ?? { at: Date.UTC(2026, 11, 24, 12) };
  const events = [];
  const calls = [];
  const bus = createBus();
  bus.on((event) => event.type === "device" && events.push(event.device));
  const vault = options.vault ?? newVault();
  const where = { host: "192.168.1.20", port: 47612, fingerprint: "AB:CD" };
  const phone = {
    async open() {
      calls.push("open");
      if (options.openFails) throw new Error("EADDRNOTAVAIL");
      return { ...where };
    },
    async close() {
      calls.push("close");
    },
  };
  const devices = createDevices({ vault, bus, phone, now: () => clock.at, isReachable: (host) => host === where.host });
  after(() => devices.dispose());
  return { devices, clock, events, calls, vault, where };
}

const keyOf = (offer) => new URLSearchParams(new URL(offer.url).hash.slice(1)).get("k");
async function phoneIn(s, docId = "doc_a") {
  const offer = await s.devices.pair("ses_a", docId);
  return { offer, ...s.devices.hello(keyOf(offer), "phone", "Pixel") };
}

describe("one-time keys", () => {
  it("opens once, with a long token that is never stored", () => {
    const { devices, vault } = setup();
    const key = devices.issueKey("desktop", "Window");
    assert.ok(Buffer.from(key, "base64url").length >= 16);
    const { token, device } = devices.hello(key, "desktop", "");
    assert.equal(Buffer.from(token, "base64url").length, 32);
    assert.equal(device.status, "connected");
    assert.equal(device.name, "Window");
    assert.equal(devices.authenticate(token).id, device.id);
    assert.throws(() => devices.hello(key, "desktop", ""), code("not_signed_in"));
    assert.deepEqual(vault.list("devices"), []);
  });

  it("ends after 60 seconds", () => {
    const { devices, clock } = setup();
    const [early, late] = [devices.issueKey("browser", "A"), devices.issueKey("browser", "B")];
    clock.at += 59 * SECOND;
    devices.hello(early, "browser", "A");
    clock.at += SECOND;
    assert.throws(() => devices.hello(late, "browser", "B"), code("not_signed_in"));
  });

  it("lets the key say what the device is, and refuses odd input", async () => {
    const s = setup();
    const offer = await s.devices.pair("ses_a", null);
    assert.equal(s.devices.hello(keyOf(offer), "desktop", "x").device.kind, "phone");
    for (const bad of [undefined, null, "", 4, {}, "x".repeat(5000), "nope"]) {
      assert.throws(() => s.devices.hello(bad, "desktop", "x"), code("not_signed_in"));
      assert.equal(s.devices.authenticate(bad), null);
    }
    assert.throws(() => s.devices.issueKey("phone", "x"), code("bad_request"));
  });

  it("cleans the name shown beside the yes button", () => {
    const { devices } = setup();
    const { device } = devices.hello(devices.issueKey("browser", ""), "browser", `Safari\n\u202eevil\u0000 ${"é".repeat(90)}`);
    assert.match(device.name, /^Safari evil é+$/);
    assert.equal([...device.name].length, 60);
  });
});

describe("the Word pane asks", () => {
  it("waits for a yes, then gets a token that lasts 90 days from its last use", () => {
    const s = setup();
    const ask = s.devices.ask("word", "Word");
    assert.match(ask.code, /^\d{4}$/);
    assert.deepEqual(s.devices.askState(ask.id, ask.secret), { status: "waiting" });
    assert.equal(s.events[0].status, "waiting");
    assert.equal(s.events[0].code, ask.code);
    s.devices.decide(ask.id, true);
    const state = s.devices.askState(ask.id, ask.secret);
    assert.equal(state.status, "accepted");
    assert.equal(state.device.code, ask.code);
    s.clock.at += 80 * DAY;
    assert.ok(s.devices.authenticate(state.token));
    s.clock.at += 80 * DAY;
    assert.ok(s.devices.authenticate(state.token));
    s.clock.at += 90 * DAY;
    assert.equal(s.devices.authenticate(state.token), null);
    assert.deepEqual(s.vault.list("devices"), []);
  });

  it("cannot be read without the secret: every code fails, and says nothing about ids", () => {
    const { devices } = setup();
    const ask = devices.ask("word", "Word");
    devices.decide(ask.id, true);
    for (let n = 0; n < 10_000; n += 1) {
      assert.throws(() => devices.askState(ask.id, String(n).padStart(4, "0")), code("not_found"));
    }
    assert.throws(() => devices.askState("dev_unknown", ask.secret), code("not_found"));
    assert.equal(devices.askState(ask.id, ask.secret).status, "accepted");
  });

  it("holds at most three at once, and ends on a no or after five minutes", () => {
    const { devices, clock } = setup();
    const [first, second] = [1, 2, 3].map(() => devices.ask("word", "Word"));
    assert.throws(() => devices.ask("word", "Word"), code("busy"));
    assert.equal(devices.decide(first.id, false).status, "revoked");
    assert.equal(devices.askState(first.id, first.secret).status, "refused");
    assert.throws(() => devices.decide(first.id, true), code("not_found"));
    devices.ask("word", "Word");
    clock.at += 5 * MINUTE;
    assert.throws(() => devices.decide(second.id, true), code("not_found"));
    assert.equal(devices.askState(second.id, second.secret).status, "refused");
    assert.deepEqual(devices.list(), []);
    clock.at += 5 * MINUTE;
    assert.throws(() => devices.askState(second.id, second.secret), code("not_found"));
  });

  it("forgets an accepted pane that never came for its token", () => {
    const { devices, clock } = setup();
    const ask = devices.ask("word", "Word");
    devices.decide(ask.id, true);
    clock.at += 3 * MINUTE;
    assert.deepEqual(devices.list(), []);
  });

  it("is not a way in for a phone", () => {
    const { devices } = setup();
    assert.throws(() => devices.ask("phone", "x"), code("not_allowed"));
    assert.throws(() => devices.ask("desktop", "x"), code("not_allowed"));
  });
});

describe("a phone", () => {
  it("gets an address, a QR and a key of five minutes", async () => {
    const s = setup();
    const offer = await s.devices.pair("ses_a", "doc_a");
    assert.match(offer.url, /^https:\/\/192\.168\.1\.20:47612\/#k=[\w-]{43}&s=ses_a$/);
    assert.equal(offer.fingerprint, "AB:CD");
    assert.ok(offer.qr.length >= 21 && offer.qr.every((row) => row.length === offer.qr.length));
    // The three corners every reader looks for.
    const last = offer.qr.length - 7;
    for (const [r, c] of [[0, 0], [0, last], [last, 0]]) {
      assert.ok([0, 1, 2, 3, 4, 5, 6].every((i) => offer.qr[r][c + i] && offer.qr[r + 6][c + i]));
    }
    s.clock.at += 5 * MINUTE;
    assert.throws(() => s.devices.hello(keyOf(offer), "phone", "x"), code("not_signed_in"));
    await settle();
    assert.deepEqual(s.calls, ["open", "close"]);
  });

  it("opens nothing until the computer says yes, then one document of one conversation", async () => {
    const s = setup();
    const { token, device } = await phoneIn(s);
    const waiting = s.devices.authenticate(token);
    assert.equal(waiting.status, "waiting");
    for (const target of [{}, { sessionId: "ses_a" }, { sessionId: "" }, { docId: "doc_a" }, { sessionId: "ses_a", docId: "doc_a" }]) {
      assert.equal(s.devices.allows(waiting.scope, target), false);
    }
    s.devices.seen(device.id, true);
    assert.equal(s.devices.authenticate(token).status, "waiting");
    assert.deepEqual(s.vault.list("devices"), []);

    assert.equal(s.devices.decide(device.id, true).code, device.code);
    const { scope } = s.devices.authenticate(token);
    assert.deepEqual(scope, { sessionId: "ses_a", docId: "doc_a", canEdit: true, canApprove: false, memory: true });
  });

  it("lasts twelve hours whatever its use, and closes the listener at its end", async () => {
    const s = setup();
    const { token, device } = await phoneIn(s);
    s.devices.decide(device.id, true);
    s.clock.at += 12 * HOUR - 1;
    assert.ok(s.devices.authenticate(token));
    s.clock.at += 1;
    assert.equal(s.devices.authenticate(token), null);
    await settle();
    assert.deepEqual(s.calls, ["open", "close"]);
    assert.equal(s.events.at(-1).status, "revoked");
  });

  it("is dropped after five minutes without an answer", async () => {
    const s = setup();
    const { token } = await phoneIn(s);
    s.clock.at += 5 * MINUTE;
    assert.equal(s.devices.authenticate(token), null);
  });

  it("revoked while connected: the token dies at once, the listener closes with the last phone", async () => {
    const s = setup();
    const one = await phoneIn(s);
    const two = await phoneIn(s);
    for (const { device } of [one, two]) {
      s.devices.decide(device.id, true);
      s.devices.seen(device.id, true);
    }
    s.devices.revoke(one.device.id);
    assert.equal(s.devices.authenticate(one.token), null);
    assert.deepEqual([s.events.at(-1).id, s.events.at(-1).status], [one.device.id, "revoked"]);
    await settle();
    assert.deepEqual(s.calls, ["open"]);
    assert.ok(s.devices.authenticate(two.token));
    s.devices.revoke(two.device.id);
    await settle();
    assert.deepEqual(s.calls, ["open", "close"]);
    assert.deepEqual(s.vault.list("devices"), []);
    assert.throws(() => s.devices.revoke(two.device.id), code("not_found"));
  });

  it("only the last offer works, and an open offer keeps the listener", async () => {
    const s = setup();
    const { device } = await phoneIn(s);
    const old = await s.devices.pair("ses_a", null);
    const current = await s.devices.pair("ses_a", null);
    assert.throws(() => s.devices.hello(keyOf(old), "phone", "x"), code("not_signed_in"));
    s.devices.revoke(device.id);
    await settle();
    assert.deepEqual(s.calls, ["open"]);
    s.devices.hello(keyOf(current), "phone", "x");
  });

  it("a code that is no longer shown opens nothing, and the listener closes", async () => {
    const s = setup();
    const offer = await s.devices.pair("ses_a", null);
    s.devices.endPairing();
    assert.throws(() => s.devices.hello(keyOf(offer), "phone", "x"), code("not_signed_in"));
    await settle();
    assert.deepEqual(s.calls, ["open", "close"]);
    s.devices.endPairing();
    await settle();
    assert.deepEqual(s.calls, ["open", "close"], "nothing was left to end");
    s.devices.hello(keyOf(await s.devices.pair("ses_a", null)), "phone", "x");
    assert.throws(() => s.devices.hello(s.devices.issueKey("browser", "A") + "x", "browser", "A"), code("not_signed_in"));
  });

  it("the end of a code keeps the phone that asked, the phone that is in, and the other keys", async () => {
    const s = setup();
    const inside = await phoneIn(s);
    s.devices.decide(inside.device.id, true);
    const waiting = await phoneIn(s);
    const browser = s.devices.issueKey("browser", "A");
    await s.devices.pair("ses_a", null);
    s.devices.endPairing();
    await settle();
    assert.deepEqual(s.calls, ["open"]);
    assert.ok(s.devices.authenticate(inside.token));
    assert.equal(s.devices.list().find((device) => device.id === waiting.device.id).status, "waiting");
    assert.equal(s.devices.decide(waiting.device.id, true).status, "connected");
    s.devices.hello(browser, "browser", "A");
  });

  it("a code closed before it could be shown opens nothing; the next one does", async () => {
    const s = setup();
    const early = s.devices.pair("ses_a", null);
    s.devices.endPairing();
    const next = s.devices.pair("ses_a", null);
    const [closed, shown] = [await early, await next];
    assert.throws(() => s.devices.hello(keyOf(closed), "phone", "x"), code("not_signed_in"));
    s.devices.hello(keyOf(shown), "phone", "x");
    const alone = setup();
    const only = alone.devices.pair("ses_a", null);
    alone.devices.endPairing();
    const offer = await only;
    assert.throws(() => alone.devices.hello(keyOf(offer), "phone", "x"), code("not_signed_in"));
    await settle();
    assert.deepEqual(alone.calls, ["open", "close"]);
  });

  it("gets a new address when the computer changed network", async () => {
    const s = setup();
    await s.devices.pair("ses_a", null);
    s.where.host = "10.0.0.4";
    const offer = await s.devices.pair("ses_a", null);
    assert.match(offer.url, /^https:\/\/10\.0\.0\.4:/);
    assert.deepEqual(s.calls, ["open", "close", "open"]);
  });

  it("is disconnected when the computer locks", async () => {
    const s = setup();
    const { token, device } = await phoneIn(s);
    s.devices.decide(device.id, true);
    const offer = await s.devices.pair("ses_a", null);
    s.devices.lock();
    assert.equal(s.devices.authenticate(token), null);
    assert.throws(() => s.devices.hello(keyOf(offer), "phone", "x"), code("not_signed_in"));
    await settle();
    assert.deepEqual(s.calls, ["open", "close"]);
  });

  it("needs a conversation and a network", async () => {
    const s = setup({ openFails: true });
    for (const bad of ["", null, "a/b", "a&k=1"]) await assert.rejects(s.devices.pair(bad, null), code("bad_request"));
    await assert.rejects(s.devices.pair("ses_a", null), code("offline"));
  });
});

describe("scopes", () => {
  it("follows exact rules", () => {
    const { allows } = setup().devices;
    const full = { sessionId: null, docId: null, canEdit: true, canApprove: true };
    const oneDoc = { sessionId: "s", docId: "d", canEdit: true, canApprove: false };
    const oneSession = { ...oneDoc, docId: null };
    const reader = { ...oneDoc, canEdit: false };
    const table = [
      [full, {}, true],
      [full, { admin: true }, true],
      [full, { sessionId: "x", docId: "y", write: true, approve: true }, true],
      [{ ...full, canApprove: false }, { admin: true }, false],
      [oneDoc, {}, false],
      [oneDoc, { admin: true }, false],
      [oneDoc, { sessionId: "s" }, true],
      [oneDoc, { sessionId: "s", write: true }, true],
      [oneDoc, { sessionId: "s", approve: true }, false],
      [oneDoc, { sessionId: "x" }, false],
      [oneDoc, { docId: "d" }, true],
      [oneDoc, { sessionId: "x", docId: "d" }, false],
      [oneDoc, { sessionId: "s", docId: "x" }, false],
      [oneSession, { sessionId: "s", docId: "x", write: true }, true],
      [oneSession, { docId: "x" }, false],
      [reader, { sessionId: "s", docId: "d" }, true],
      [reader, { sessionId: "s", docId: "d", write: true }, false],
    ];
    for (const [scope, target, expected] of table) {
      assert.equal(allows(scope, target), expected, JSON.stringify([scope, target]));
    }
  });
});

describe("after a restart", () => {
  it("remembers Word, phones and browser tabs, not the window, and keeps no secret on disk", async () => {
    const dir = folder();
    const s = setup({ vault: newVault(dir) });
    const ask = s.devices.ask("word", "Word");
    s.devices.decide(ask.id, true);
    const word = s.devices.askState(ask.id, ask.secret);
    const phone = await phoneIn(s);
    s.devices.decide(phone.device.id, true);
    const browser = s.devices.hello(s.devices.issueKey("browser", "Web"), "browser", "Web");
    const window = s.devices.hello(s.devices.issueKey("desktop", "Cocoon"), "desktop", "Cocoon");
    const stored = JSON.stringify(s.vault.list("devices").map((name) => s.vault.read(name)));
    assert.ok(!stored.includes(word.token) && !stored.includes(phone.token));

    const again = setup({ vault: newVault(dir), clock: s.clock });
    assert.equal(again.devices.authenticate(window.token), null);
    assert.deepEqual(again.devices.list().map((d) => [d.kind, d.status]).sort(), [["browser", "offline"], ["phone", "offline"], ["word", "offline"]]);
    assert.equal(again.devices.authenticate(browser.token).id, browser.device.id);
    assert.equal(again.devices.authenticate(word.token).id, ask.id);
    assert.equal(again.devices.authenticate(phone.token).scope.sessionId, "ses_a");
    assert.equal(await again.devices.resume(), true);
    assert.deepEqual(again.calls, ["open"]);

    again.devices.revoke(ask.id);
    const third = setup({ vault: newVault(dir), clock: { at: s.clock.at + 12 * HOUR } });
    assert.deepEqual(third.devices.list(), []);
    assert.equal(await third.devices.resume(), false);
  });

  it("writes the last use at most every 30 seconds", () => {
    const vault = newVault();
    let writes = 0;
    const counted = { ...vault, write: (...args) => ((writes += 1), vault.write(...args)) };
    const s = setup({ vault: counted });
    const ask = s.devices.ask("word", "Word");
    s.devices.decide(ask.id, true);
    for (let i = 0; i < 29; i += 1) {
      s.clock.at += SECOND;
      s.devices.seen(ask.id, i % 2 === 0);
    }
    assert.equal(writes, 1);
    s.clock.at += SECOND;
    s.devices.seen(ask.id, true);
    assert.equal(writes, 2);
  });
});

describe("certificates", () => {
  const serve = (pair, options) =>
    new Promise((resolve, reject) => {
      const server = https.createServer({ key: pair.key, cert: pair.cert }, (_req, res) => res.end("ok"));
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address();
        const request = https.get({ host: "127.0.0.1", port, agent: false, ...options }, (res) => {
          res.resume();
          res.on("end", () => server.close(() => resolve(res.statusCode)));
        });
        request.on("error", (error) => server.close(() => reject(error)));
      });
    });

  it("makes a constrained authority and a leaf that Node reads and trusts", async () => {
    const vault = newVault();
    const made = createTls({ vault }).forLocalhost();
    const [ca, leaf] = [new X509Certificate(made.ca), new X509Certificate(made.cert)];
    assert.equal(ca.ca, true);
    assert.equal(leaf.ca, false);
    assert.ok(leaf.checkIssued(ca) && leaf.verify(ca.publicKey) && ca.verify(ca.publicKey));
    assert.equal(leaf.subjectAltName, "DNS:localhost, IP Address:127.0.0.1");
    assert.deepEqual(leaf.keyUsage, ["1.3.6.1.5.5.7.3.1"]);
    assert.equal(Math.round((Date.parse(leaf.validTo) - Date.parse(leaf.validFrom)) / DAY), 397);
    assert.equal(Math.round((Date.parse(ca.validTo) - Date.parse(ca.validFrom)) / DAY), 3650);
    assert.match(made.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    assert.equal(await serve(made, { ca: made.ca }), 200);
    assert.equal(await serve(made, { ca: made.ca, host: "localhost", family: 4 }), 200);
    await assert.rejects(serve(made, {}), /self-signed|unable to/i);
  });

  it("signs private addresses only", async () => {
    const tls = createTls({ vault: newVault() });
    const { ca } = tls.forLocalhost();
    const made = tls.forNetwork(["127.0.0.1", "192.168.1.20"]);
    assert.equal(new X509Certificate(made.cert).subjectAltName, "IP Address:127.0.0.1, IP Address:192.168.1.20");
    assert.equal(await serve(made, { ca }), 200);
    for (const bad of [[], ["8.8.8.8"], ["172.32.0.1"], ["example.com"]]) assert.throws(() => tls.forNetwork(bad), code("unsupported"));
    assert.ok(isPrivateAddress("172.31.255.1") && !isPrivateAddress("192.169.0.1") && !isPrivateAddress("::1"));
  });

  it("keeps a certificate, and renews it 30 days before its end or for another address", () => {
    const vault = newVault();
    const clock = { at: Date.now() };
    const tls = createTls({ vault, now: () => clock.at });
    const first = tls.forLocalhost();
    assert.deepEqual(createTls({ vault, now: () => clock.at }).forLocalhost(), first);
    clock.at += 365 * DAY;
    assert.equal(tls.forLocalhost().fingerprint, first.fingerprint);
    clock.at += 2 * DAY;
    const renewed = tls.forLocalhost();
    assert.notEqual(renewed.fingerprint, first.fingerprint);
    assert.equal(renewed.ca, first.ca);
    const home = tls.forNetwork(["192.168.1.20"]);
    assert.equal(tls.forNetwork(["192.168.1.20"]).fingerprint, home.fingerprint);
    assert.notEqual(tls.forNetwork(["10.0.0.4"]).fingerprint, home.fingerprint);
    clock.at += 9 * 365 * DAY;
    assert.notEqual(tls.forLocalhost().ca, first.ca);
  });

  const openssl = spawnSync("openssl", ["version"]).status === 0;
  it("passes openssl, which refuses a name outside the constraints", { skip: !openssl }, () => {
    const dir = folder();
    const now = Date.now();
    const authority = createAuthority({ commonName: "Test authority", days: 3650, now });
    const file = (name, text) => {
      fs.writeFileSync(path.join(dir, name), text);
      return path.join(dir, name);
    };
    const ca = file("ca.pem", authority.cert);
    const verify = (hosts, ...extra) => {
      const leaf = createLeaf({ authority, authorityName: "Test authority", commonName: "Cocoon local server", hosts, days: 397, now });
      return spawnSync("openssl", ["verify", "-x509_strict", "-purpose", "sslserver", ...extra, "-CAfile", ca, file("leaf.pem", leaf.cert)], { encoding: "utf8" });
    };
    const good = verify(["localhost", "127.0.0.1"], "-verify_hostname", "localhost");
    assert.equal(good.status, 0, good.stderr);
    assert.equal(verify(["10.2.3.4"], "-verify_ip", "10.2.3.4").status, 0);
    for (const outside of ["bank.example", "8.8.8.8"]) {
      const refused = verify([outside]);
      assert.notEqual(refused.status, 0);
      assert.match(refused.stderr, /permitted subtree violation/);
    }
    const text = execFileSync("openssl", ["x509", "-in", ca, "-noout", "-text"], { encoding: "utf8" });
    assert.match(text, /CA:TRUE, pathlen:0/);
    assert.match(text, /Name Constraints: critical/);
  });
});

describe("the address for a phone", () => {
  const ip = (address, extra = {}) => ({ address, family: "IPv4", internal: false, netmask: "255.255.255.0", ...extra });

  it("prefers Wi-Fi over cable, and never gives a VPN or a virtual machine", () => {
    const interfaces = {
      lo0: [ip("127.0.0.1", { internal: true })],
      utun4: [ip("10.8.0.2")],
      bridge100: [ip("192.168.64.1")],
      "vEthernet (WSL)": [ip("172.20.0.1")],
      corp0: [ip("10.9.0.3", { netmask: "255.255.255.255" })],
      en5: [ip("192.168.1.30")],
      en0: [ip("fe80::1", { family: "IPv6" }), ip("192.168.1.20")],
      en7: [ip("169.254.3.4"), ip("24.48.0.9")],
    };
    assert.equal(pickLanAddress(interfaces), "192.168.1.20");
    assert.equal(pickLanAddress({ ...interfaces, en0: [] }), "192.168.1.30");
    assert.equal(pickLanAddress({ ...interfaces, en0: [], en5: [] }), null);
    assert.equal(hasAddress("192.168.1.30", interfaces), true);
    assert.equal(hasAddress("192.168.1.31", interfaces), false);
    assert.equal(pickLanAddress({ utun4: interfaces.utun4 }), null);
    assert.equal(pickLanAddress({ "Wi-Fi": [ip("10.0.0.4")], Ethernet: [ip("192.168.0.4")] }), "10.0.0.4");
  });
});
