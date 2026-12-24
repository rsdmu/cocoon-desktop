import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { load, repoRoot } from "./_dist.mjs";

const { createWord, WORD_ADDIN_ID } = await load("gateway/word.js");
const assetsDir = path.join(repoRoot, "packages/desktop/assets");

// Two public certificates made for these tests. Nothing trusts them.
const CA = `-----BEGIN CERTIFICATE-----
MIIDFTCCAf2gAwIBAgIUXDX7xPzTQ0lUhZbQTatWaQPPiLAwDQYJKoZIhvcNAQEL
BQAwGTEXMBUGA1UEAwwOQ29jb29uIHRlc3QgQ0EwIBcNMjYxMjI0MTY1MjQ0WhgP
MjEyNjExMzAxNjUyNDRaMBkxFzAVBgNVBAMMDkNvY29vbiB0ZXN0IENBMIIBIjAN
BgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA5/wrP43eRX4KL86lk+phwhJ6F4xN
Ve8RmW32SKEdpazoDANSpixbmA9nzbI15q4pFj2N7Z5SgWRUMmtZFYVMmEKWhTnL
c1ZL4yifR8lTyjk/+Au/7Qk2fp8YY3v66brme0ZK2ixcbzB+iZi8WAFvMT8Km51O
pwY8DTF+JAM42Dwn+pjlZUdLXYBlrimPBVANU3ZQE/MXPXkmcbq1uZeD7E0BsJv3
U8En26gLhOwd51VD9v1sJ4ST6ftug8TuRvasjQQB06v6Ia01FMMRfhZrdJ+5FZyY
TMKRQQ9VprD0WmEfoLrJZ1YX5LO58rTBJBUR2p3YUhqIUFFCMKrRU8c6iQIDAQAB
o1MwUTAdBgNVHQ4EFgQU3Q3In27BRcavp1LVXYaHDpKFfv4wHwYDVR0jBBgwFoAU
3Q3In27BRcavp1LVXYaHDpKFfv4wDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0B
AQsFAAOCAQEAWha5PB6vORWbMglm6/IJaEzH5KxFk2X2Thu7KBQ0Ed2xOxjPv8A3
iG+FZLarTv1DUmjDREybqa4GMtXPaeLamE6rlzrSUnrW5szoDQBicimPOFKzymDC
+s9V+mU+/FPxIKGBr8OAgH5yY7+sJwqamtMBd/ElR10Pc2NgbrvKQS1DxVwGYh6p
FLILboqaMWxzPZhegM0UT9m+Iufmv3N1ACFwCtU0wgBQPnXavc00diURId9cZFHO
uH7/3e9lEE1kpQvS45NqRvSCORFHqmldA2PGw8WFGa/3U1OuluEbuiTmSPI/cg2D
5iU/3tRxpB5kitE7YfUR7lfHlkUTkNoRcQ==
-----END CERTIFICATE-----
`;
const OTHER = `-----BEGIN CERTIFICATE-----
MIIDCzCCAfOgAwIBAgIUfzNJRtIHpilgEP5yyAI7in/W+gMwDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTIyNDE2NTI0NVoYDzIxMjYx
MTMwMTY1MjQ1WjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwggEiMA0GCSqGSIb3DQEB
AQUAA4IBDwAwggEKAoIBAQDOZBln/b/x7P4xWoS5LHmzz2/IpgvTvCbSIKPJysEv
3j3aMjSztYdrJnmrVeJb5K+Ti4c02EIZYADvoXcO5d9A2dAlYwxNFAjE7rz0z1T/
WNWxqFKrQa0e/fPXYPqeiGMRL7Bbe//QoiQYsWKWeRiJdg74Xwc+dFWtnxZnBthn
PYce42e4XwDmHm2PrxCg7g4qxu1ecFYdpYFsVPP8t4410lgEJQdg9iMtMpVgtGJt
0p/iYAYrFn6XsXnWEo7ejeSlAwXye6nj4+wjBB5mQIJA1kSeZ5VkPWwo/GtjjkV3
4xJsouL2j2MMpVsEBrIv52lrvV2yc19l+65pZX/SKWvBAgMBAAGjUzBRMB0GA1Ud
DgQWBBR4OcZkjwgd6CtE85N2f4EtdTH/0TAfBgNVHSMEGDAWgBR4OcZkjwgd6CtE
85N2f4EtdTH/0TAPBgNVHRMBAf8EBTADAQH/MA0GCSqGSIb3DQEBCwUAA4IBAQCe
CdM77YI/s0NlrO677FCcKWpnqgGCvrthCgnW9avJBIdd0wfyVYX0kNTFZhIsaSvv
EUCobzTfiq3JVrvS2DHLcZ08l9mMw1AyX4nnjTNUaZV/Ad13BxXmpMy3HFotQMdG
DX72iqoMZuTje9oRQjLGvuwjYkc22cKrytPKodEVS7rIBLDVdG9Fwxiw+AY8ZnY7
dhtkzpaZpQs3EQL/X+MdboNyYPklZMzGGvxPhP4EBE+lCfejjGdADkxDx2pPnTxH
gKdlrrNZkjNREKScZLsd6owBJWelyK7EfAvJX1Z5YeLzdxGQOHr4nZaRDPplPAz9
o6mRGwKYkfjTrnnR7UMR
-----END CERTIFICATE-----
`;
const sha = (pem, kind) => new X509Certificate(pem)[kind].replaceAll(":", "");

const REG = "C:\\Windows\\System32\\reg.exe";
const CERTUTIL = "C:\\Windows\\System32\\certutil.exe";
const WEF = "HKCU\\SOFTWARE\\Microsoft\\Office\\16.0\\Wef\\Developer";
const SECURITY = "/usr/bin/security";

const made = [];
afterEach(() => {
  while (made.length) fs.rmSync(made.pop(), { recursive: true, force: true });
});

/** A computer that is only a folder: no program is ever started. */
function computer(platform, { word = true, opened = true, agrees = true, registry = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon word é "));
  made.push(root);
  const home = path.join(root, "Zoé Côté");
  const apps = path.join(root, "Applications");
  const dataDir = path.join(home, "Données de Cocoon");
  const container = path.join(home, "Library/Containers/com.microsoft.Word");
  fs.mkdirSync(dataDir, { recursive: true });
  if (word) fs.mkdirSync(path.join(apps, "Microsoft Word.app"), { recursive: true });
  if (opened) fs.mkdirSync(path.join(container, "Data/Documents"), { recursive: true });

  const pc = { home, dataDir, container, calls: [], trusted: false, addin: false, agrees, ca: CA, starts: 0, stops: 0, connected: false };
  const answer = (command, args) => {
    const [verb] = args;
    if (command === SECURITY) {
      if (verb === "verify-cert") return pc.trusted;
      if (verb === "add-trusted-cert") return pc.agrees && (pc.trusted = true);
      if (verb === "delete-certificate") return pc.agrees && !(pc.trusted = false);
    }
    if (command === REG) {
      if (verb === "query" && args[1].includes("App Paths")) return word && args[1].startsWith("HKLM");
      if (verb === "query") return pc.addin;
      if (verb === "add") return registry && (pc.addin = true);
      if (verb === "delete") return !(pc.addin = false);
    }
    if (command === CERTUTIL) {
      if (args[1] === "-verifystore") return pc.trusted;
      if (args[1] === "-addstore") return pc.agrees && (pc.trusted = true);
      if (args[1] === "-delstore") return pc.agrees && !(pc.trusted = false);
    }
    throw new Error(`Unexpected command: ${command} ${args.join(" ")}`);
  };
  pc.make = (over = {}) =>
    createWord({
      tls: { forLocalhost: () => ({ key: "", cert: OTHER, ca: pc.ca, fingerprint: "" }) },
      dataDir,
      assetsDir,
      wordPort: 47611,
      isConnected: () => pc.connected,
      listener: { start: async () => void pc.starts++, stop: async () => void pc.stops++ },
      run: async (command, args) => {
        pc.calls.push([command, ...args]);
        return { code: answer(command, args) ? 0 : 1, stdout: "", stderr: "" };
      },
      home,
      platform,
      applicationDirs: [apps],
      systemRoot: "C:\\Windows",
      ...over,
    });
  pc.did = (word) => pc.calls.filter((call) => call.includes(word));
  return pc;
}

/* ───────── The manifest ───────── */

/** Enough of an XML reader for a file we wrote: names, attributes, words, and strict nesting. */
function parse(xml) {
  const top = { name: "#", attrs: {}, children: [], text: "" };
  const stack = [top];
  const token = /<\?[^]*?\?>|<!--[^]*?-->|<\/([\w:]+)\s*>|<([\w:]+)((?:\s+[\w:]+="[^"<]*")*)\s*(\/?)>|([^<]+)/gy;
  let at = 0;
  for (let m = token.exec(xml); m; m = token.exec(xml)) {
    at = token.lastIndex;
    if (m[1]) assert.equal(stack.pop().name, m[1]);
    else if (m[2]) {
      const attrs = Object.fromEntries([...m[3].matchAll(/([\w:]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
      const node = { name: m[2], attrs, children: [], text: "" };
      stack.at(-1).children.push(node);
      if (!m[4]) stack.push(node);
    } else if (m[5]) stack.at(-1).text += m[5];
  }
  assert.equal(at, xml.length, "the whole file is well formed");
  assert.equal(stack.length, 1);
  return top.children[0];
}
const names = (node) => node.children.map((c) => c.name);
const child = (node, ...way) => way.reduce((n, name) => n.children.find((c) => c.name === name), node);
const all = (node) => [node, ...node.children.flatMap(all)];

async function manifest(wordPort = 47611) {
  const pc = computer("darwin");
  const { manifestPath } = await pc.make({ wordPort }).install(false);
  const xml = fs.readFileSync(manifestPath, "utf8");
  return { xml, app: parse(xml) };
}

test("the manifest follows the order Word enforces", async () => {
  const { app } = await manifest();
  assert.equal(app.attrs["xsi:type"], "TaskPaneApp");
  assert.deepEqual(names(app), [
    "Id", "Version", "ProviderName", "DefaultLocale", "DisplayName", "Description", "IconUrl", "HighResolutionIconUrl",
    "AppDomains", "Hosts", "Requirements", "DefaultSettings", "Permissions", "VersionOverrides",
  ]);
  const over = child(app, "VersionOverrides");
  assert.deepEqual(names(over), ["Hosts", "Resources"]);
  assert.deepEqual(names(child(over, "Resources")), ["bt:Images", "bt:Urls", "bt:ShortStrings", "bt:LongStrings"]);
  const desktop = child(over, "Hosts", "Host", "DesktopFormFactor");
  assert.deepEqual(names(desktop), ["GetStarted", "FunctionFile", "ExtensionPoint"]);
  const tab = child(desktop, "ExtensionPoint", "OfficeTab");
  assert.equal(tab.attrs.id, "TabHome");
  assert.deepEqual(names(child(tab, "Group")), ["Label", "Icon", "Control"]);
  const button = child(tab, "Group", "Control");
  assert.deepEqual(names(button), ["Label", "Supertip", "Icon", "Action"]);
  assert.deepEqual(child(button, "Icon").children.map((i) => i.attrs.size), ["16", "32", "80"]);
  assert.equal(child(button, "Action").attrs["xsi:type"], "ShowTaskpane");
  assert.deepEqual(names(child(button, "Action")), ["TaskpaneId", "SourceLocation"]);
});

test("the manifest names the product, its host, its rights and its addresses", async () => {
  const { xml, app } = await manifest(50001);
  assert.equal(child(app, "Id").text, WORD_ADDIN_ID);
  assert.match(WORD_ADDIN_ID, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(child(app, "Hosts", "Host").attrs.Name, "Document");
  assert.deepEqual(child(app, "Requirements", "Sets", "Set").attrs, { Name: "WordApi", MinVersion: "1.3" });
  assert.equal(child(app, "Permissions").text, "ReadWriteDocument");
  assert.equal(child(app, "DefaultSettings", "SourceLocation").attrs.DefaultValue, "https://localhost:50001/word.html");
  assert.ok(!xml.includes("{{"));
  const urls = [...xml.matchAll(/"(https?:\/\/localhost[^"]*)"/g)].map((m) => m[1]);
  assert.equal(urls.length, 7);
  for (const url of urls) {
    assert.ok(url.startsWith("https://localhost:50001/"));
    const { pathname } = new URL(url);
    if (pathname === "/word.html") continue;
    const size = Number(/icon-(\d+)\.png$/.exec(pathname)[1]);
    const served = fs.readFileSync(path.join(repoRoot, "packages/desktop/src/renderer/public", pathname));
    assert.equal(served.readUInt32BE(16), size);
    assert.equal(served.readUInt32BE(20), size);
    assert.deepEqual(served, fs.readFileSync(path.join(assetsDir, "word", path.basename(pathname))));
  }
});

test("every word is in both languages, within its length, and every reference exists", async () => {
  const { app } = await manifest();
  const resources = child(app, "VersionOverrides", "Resources");
  const ids = resources.children.flatMap((group) => group.children.map((c) => c.attrs.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.ok(id.length <= 32, id);
  const used = all(app).map((n) => n.attrs.resid).filter(Boolean);
  assert.deepEqual([...new Set(used)].sort(), [...ids].sort());

  const check = (node, max) => {
    assert.deepEqual(node.children.map((c) => c.attrs.Locale), ["fr-FR", "fr-CA"]);
    for (const words of [node.attrs.DefaultValue, ...node.children.map((c) => c.attrs.Value)]) {
      assert.ok(words.length > 0 && words.length <= max, words);
    }
  };
  check(child(app, "DisplayName"), 125);
  check(child(app, "Description"), 250);
  child(resources, "bt:ShortStrings").children.forEach((s) => check(s, 125));
  child(resources, "bt:LongStrings").children.forEach((s) => check(s, 250));
});

/* ───────── Mac ───────── */

test("Mac: installs, trusts when asked, and removes only what is ours", async () => {
  const pc = computer("darwin");
  const word = pc.make();
  assert.deepEqual(await word.status(), {
    wordInstalled: true, addinInstalled: false, certificate: "missing", connected: false, manifestPath: null, platformSupported: true,
  });
  assert.equal(word.shouldListen(), false);
  assert.equal(pc.calls.length, 0);

  const target = path.join(pc.container, "Data/Documents/wef/cocoon.xml");
  const ca = path.join(pc.dataDir, "word/ca.pem");
  const leaf = path.join(pc.dataDir, "word/localhost.pem");
  const keychain = path.join(pc.home, "Library/Keychains/login.keychain-db");
  pc.connected = true;
  assert.deepEqual(await word.install(true), {
    wordInstalled: true, addinInstalled: true, certificate: "trusted", connected: true, manifestPath: target, platformSupported: true,
  });
  assert.equal(pc.starts, 1);
  assert.equal(word.shouldListen(), true);
  assert.equal(pc.make().shouldListen(), true, "known again at the next launch");
  assert.deepEqual(pc.did("add-trusted-cert"), [[SECURITY, "add-trusted-cert", "-r", "trustRoot", "-p", "ssl", "-k", keychain, ca]]);
  assert.deepEqual(pc.did("verify-cert")[0], [SECURITY, "verify-cert", "-c", leaf, "-c", ca, "-p", "ssl", "-n", "localhost", "-L"]);
  assert.equal(fs.readFileSync(ca, "utf8"), CA);

  await word.install(true);
  assert.equal(pc.did("add-trusted-cert").length, 1, "trust is not asked twice");

  const neighbour = path.join(path.dirname(target), "other.xml");
  fs.writeFileSync(neighbour, "x");
  const after = await word.remove();
  assert.deepEqual([after.addinInstalled, after.certificate, after.manifestPath], [false, "missing", null]);
  assert.deepEqual(pc.did("delete-certificate"), [[SECURITY, "delete-certificate", "-Z", sha(CA, "fingerprint256"), "-t", keychain]]);
  assert.ok(!fs.existsSync(target) && fs.existsSync(neighbour));
  assert.equal(pc.stops, 1);
  assert.equal(word.shouldListen(), false);
});

test("Mac: without the person's yes, everything is ready but the trust", async () => {
  const pc = computer("darwin");
  const word = pc.make();
  const status = await word.install(false);
  assert.deepEqual([status.addinInstalled, status.certificate], [true, "created"]);
  await word.install("yes");
  assert.equal(pc.did("add-trusted-cert").length, 0);
});

test("Mac: a no to the system's question is told by the status", async () => {
  const pc = computer("darwin", { agrees: false });
  const word = pc.make();
  assert.equal((await word.install(true)).certificate, "created");
  pc.agrees = true;
  assert.equal((await word.install(true)).certificate, "trusted");
  pc.agrees = false;
  const kept = await word.remove();
  assert.deepEqual([kept.addinInstalled, kept.certificate], [false, "trusted"]);
  pc.agrees = true;
  assert.equal((await word.remove()).certificate, "missing");
});

test("Mac: an authority that changed is no longer trusted, and the old one goes", async () => {
  const pc = computer("darwin");
  const word = pc.make();
  await word.install(true);
  pc.ca = OTHER;
  assert.equal((await word.status()).certificate, "created");
  await word.install(true);
  assert.equal(pc.did("delete-certificate")[0][3], sha(CA, "fingerprint256"));
  assert.equal(pc.did("add-trusted-cert").length, 2);
});

test("Mac: Word absent or never opened leaves nothing behind", async () => {
  const none = computer("darwin", { word: false });
  await assert.rejects(none.make().install(true), { code: "not_found" });
  assert.equal(none.starts, 0);

  const closed = computer("darwin", { opened: false });
  const word = closed.make();
  await assert.rejects(word.install(true), (error) => error.code === "not_found" && /Ouvrez Word/.test(error.words.fr));
  assert.ok(!fs.existsSync(closed.container));
  assert.equal(word.shouldListen(), false);
  assert.deepEqual([closed.starts, closed.stops], [1, 1]);
  assert.equal(closed.did("add-trusted-cert").length, 0);
});

test("a listener that cannot start stops the installation", async () => {
  const pc = computer("darwin");
  const word = pc.make({ listener: { start: async () => { throw new Error("port taken"); }, stop: async () => {} } });
  await assert.rejects(word.install(true), /port taken/);
  assert.equal((await word.status()).addinInstalled, false);
  assert.equal(pc.did("add-trusted-cert").length, 0);
});

/* ───────── Windows ───────── */

test("Windows: every command line, with spaces and accents in the paths", async () => {
  const pc = computer("win32");
  const word = pc.make();
  const file = path.join(pc.dataDir, "word/cocoon.xml");
  assert.match(file, /Zoé Côté.Données de Cocoon/);
  assert.deepEqual(await word.install(true), {
    wordInstalled: true, addinInstalled: true, certificate: "trusted", connected: false, manifestPath: file, platformSupported: true,
  });
  assert.deepEqual(pc.calls[0], [REG, "query", "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Winword.exe", "/ve"]);
  assert.deepEqual(pc.did("add"), [[REG, "add", WEF, "/v", WORD_ADDIN_ID, "/t", "REG_SZ", "/d", file, "/f"]]);
  const cer = path.join(pc.dataDir, "word/ca.cer");
  assert.deepEqual(pc.did("-addstore"), [[CERTUTIL, "-user", "-addstore", "Root", cer]]);
  assert.deepEqual(fs.readFileSync(cer), new X509Certificate(CA).raw);
  assert.deepEqual(pc.did("-verifystore")[0], [CERTUTIL, "-user", "-verifystore", "Root", sha(CA, "fingerprint")]);

  const after = await word.remove();
  assert.deepEqual([after.addinInstalled, after.certificate], [false, "missing"]);
  assert.deepEqual(pc.did("delete"), [[REG, "delete", WEF, "/v", WORD_ADDIN_ID, "/f"]]);
  assert.deepEqual(pc.did("-delstore"), [[CERTUTIL, "-user", "-delstore", "Root", sha(CA, "fingerprint")]]);
  assert.equal(pc.stops, 1);
});

test("Windows: a refused registry is said, and nothing stays", async () => {
  const pc = computer("win32", { registry: false });
  const word = pc.make();
  await assert.rejects(word.install(true), { code: "not_allowed" });
  assert.equal(word.shouldListen(), false);
  assert.equal(pc.stops, 1);
  assert.equal(pc.did("-addstore").length, 0);
});

/* ───────── Elsewhere ───────── */

test("Linux: not supported, and nothing is started", async () => {
  const pc = computer("linux");
  const word = pc.make();
  assert.equal((await word.status()).platformSupported, false);
  await assert.rejects(word.install(true), { code: "unsupported" });
  assert.equal((await word.remove()).addinInstalled, false);
  assert.deepEqual([pc.calls.length, pc.starts, word.shouldListen()], [0, 0, false]);
});

test("two requests at once are done one after the other", async () => {
  const pc = computer("darwin");
  const word = pc.make();
  const [first, second] = await Promise.all([word.install(true), word.remove()]);
  assert.equal(first.addinInstalled, true);
  assert.equal(second.addinInstalled, false);
});
