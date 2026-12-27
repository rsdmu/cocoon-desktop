import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { gzipSync } from "node:zlib";
import { load } from "./_dist.mjs";

const { createBrowserReader } = await load("gateway/connectors/browser.js");
const { isPublicAddress } = await load("gateway/connectors/publicAddress.js");
const { htmlToText } = await load("gateway/connectors/html.js");
const { decodeEntities, MAX_TEXT_BYTES } = await load("gateway/connectors/characters.js");

const never = new AbortController().signal;
const pages = new Map();
const seen = [];
let server;
let base;

before(async () => {
  server = http.createServer((request, response) => {
    seen.push({ method: request.method, headers: request.headers });
    const page = pages.get(request.url);
    if (page === "hang") return;
    if (!page) return response.writeHead(404).end();
    response.writeHead(page.status ?? 200, { "content-type": "text/html; charset=utf-8", ...page.headers });
    response.end(page.body ?? "");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const local = (extra = {}) => createBrowserReader({ allowPrivate: true, ...extra });
const refused = async (promise, code, words) => {
  await assert.rejects(promise, (error) => {
    assert.equal(error.name, "GatewayError", String(error));
    assert.equal(error.code, code);
    assert.ok(error.words.en && error.words.fr);
    if (words) assert.match(error.words.en, words);
    return true;
  });
};
/** A reader whose names resolve to `addresses` and whose connection must not be used, or is `fetch`. */
const guarded = (addresses, fetch = () => assert.fail("connected")) =>
  createBrowserReader({ resolve: async () => addresses, fetch });
const answer = (body, headers = {}, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/html", ...headers } });

test("an address makes one item, anything else none", async () => {
  const reader = createBrowserReader();
  const [item, ...rest] = await reader.items(" www.quebec.ca/emploi ");
  assert.deepEqual(rest, []);
  assert.deepEqual(item, {
    id: "https://www.quebec.ca/emploi", connectorId: "browser", kind: "page",
    title: "quebec.ca/emploi", subtitle: "https://www.quebec.ca/emploi",
  });
  assert.equal((await reader.items("http://exemple.ca"))[0].id, "https://exemple.ca/");
  for (const query of ["", "budget", "budget 2026.ca x", "rapport.pdf", "a@b.ca", "ftp://a.ca", "file:///etc/hosts", "javascript:alert(1)", "https://u:p@a.ca", "3.14"]) {
    assert.deepEqual(await reader.items(query), [], query);
  }
});

test("reads a page, without cookies, under a plain name", async () => {
  pages.set("/a", { headers: { "set-cookie": "s=1" }, body: "<title>Caf&eacute;</title><h1>Bonjour</h1><p>Été</p>" });
  seen.length = 0;
  const page = await local().read(`${base}/a#part`, never);
  assert.deepEqual(page, { title: "Café", text: "# Bonjour\n\nÉté", url: `${base}/a` });
  await local().read(`${base}/a`, never);
  assert.equal(seen[0].method, "GET");
  assert.equal(seen[0].headers["user-agent"], "Cocoon");
  for (const name of ["cookie", "authorization", "referer", "accept-language"]) assert.equal(seen[1].headers[name], undefined);
});

test("connects to the checked address, asked for once", async () => {
  pages.set("/pin", { body: "<p>pinned</p>" });
  let asked = 0;
  const reader = local({ resolve: async () => (asked++, ["127.0.0.1"]) });
  const page = await reader.read(`http://site.invalid:${server.address().port}/pin`, never);
  assert.equal(page.text, "pinned");
  assert.equal(page.title, "site.invalid");
  assert.equal(asked, 1);
});

test("follows five redirects and no more", async () => {
  for (let step = 0; step < 6; step += 1) pages.set(`/r${step}`, { status: 302, headers: { location: `/r${step + 1}` } });
  pages.set("/r6", { body: "<p>arrived</p>" });
  assert.equal((await local().read(`${base}/r1`, never)).url, `${base}/r6`);
  await refused(local().read(`${base}/r0`, never), "unsupported", /address to address/);
});

test("reads plain text, JSON, old charsets and packed pages", async () => {
  pages.set("/t", { headers: { "content-type": "text/plain" }, body: "a\r\nb" });
  pages.set("/j", { headers: { "content-type": "application/json" }, body: '{"a":1}' });
  pages.set("/l", { headers: { "content-type": "text/html; charset=ISO-8859-1" }, body: Buffer.from("<p>été</p>", "latin1") });
  pages.set("/m", { headers: { "content-type": "text/html" }, body: Buffer.from('<meta http-equiv="x" content="text/html; charset=windows-1252"><p>\x9cuvre à</p>', "latin1") });
  pages.set("/g", { headers: { "content-encoding": "gzip" }, body: gzipSync("<p>packed</p>") });
  const text = async (path) => (await local().read(base + path, never)).text;
  assert.equal(await text("/t"), "a\nb");
  assert.equal(await text("/j"), '{"a":1}');
  assert.equal(await text("/l"), "été");
  assert.equal(await text("/m"), "œuvre à");
  assert.equal(await text("/g"), "packed");
});

test("refuses other types, big pages, bad answers, each in words", async () => {
  pages.set("/pdf", { headers: { "content-type": "application/pdf" }, body: "%PDF" });
  pages.set("/zip", { headers: { "content-type": "application/zip" }, body: "PK" });
  pages.set("/big", { body: Buffer.alloc(3 * 1024 * 1024 + 1, 97) });
  pages.set("/bomb", { headers: { "content-encoding": "gzip" }, body: gzipSync(Buffer.alloc(50 * 1024 * 1024)) });
  pages.set("/badzip", { headers: { "content-encoding": "gzip" }, body: "not packed" });
  pages.set("/empty", { body: "<script>app()</script>" });
  pages.set("/403", { status: 403 });
  pages.set("/429", { status: 429 });
  pages.set("/500", { status: 500 });
  const read = (path) => local().read(base + path, never);
  await refused(read("/pdf"), "unsupported", /PDF/);
  await refused(read("/zip"), "unsupported");
  await refused(read("/big"), "too_large");
  await refused(read("/bomb"), "too_large");
  await refused(read("/badzip"), "offline");
  await refused(read("/empty"), "unsupported", /no words/);
  await refused(read("/none"), "not_found");
  await refused(read("/403"), "not_allowed");
  await refused(read("/429"), "busy");
  await refused(read("/500"), "offline");
  await refused(local().read("http://127.0.0.1:1/", never), "offline");
});

test("stops when it is too slow, or when the person stops it", async () => {
  pages.set("/hang", "hang");
  await refused(local({ timeoutMs: 80 }).read(`${base}/hang`, never), "offline", /too long/);
  const slowName = local({ timeoutMs: 80, resolve: () => new Promise(() => undefined) });
  await refused(slowName.read("http://slow.invalid/", never), "offline", /too long/);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 30);
  await assert.rejects(local().read(`${base}/hang`, stop.signal), { name: "AbortError" });
});

test("tells public addresses from all the others", () => {
  for (const address of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "2a00:1450::1"]) assert.ok(isPublicAddress(address), address);
  for (const address of [
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.0.0.1",
    "192.168.1.1", "198.18.0.1", "224.0.0.1", "255.255.255.255", "::", "::1", "::ffff:8.8.8.8", "::ffff:7f00:1", "::7f00:1",
    "64:ff9b::7f00:1", "64:ff9b:1::1", "fc00::1", "fd12::1", "fe80::1", "fe80::1%en0", "fec0::1", "ff02::1", "2001::1",
    "2001:db8::1", "2002:7f00:1::", "3fff::1", "100::1", "not an address", "",
  ]) assert.ok(!isPublicAddress(address), address);
});

test("refuses private places before any connection", async () => {
  for (const address of ["127.0.0.1", "10.0.0.1", "::1", "::ffff:127.0.0.1", "64:ff9b::a00:1", "169.254.169.254"]) {
    await refused(guarded([address]).read("https://example.com/", never), "not_allowed", /private/);
  }
  await refused(guarded(["93.184.216.34", "10.0.0.1"]).read("https://example.com/", never), "not_allowed", /private/);
  const open = guarded(["93.184.216.34"]);
  for (const url of [
    "https://127.0.0.1/", "https://2130706433/", "https://0x7f.1/", "https://0177.0.0.1/", "https://127.1/", "https://0/",
    "https://１２７.0.0.1/", "https://[::1]/", "https://[::ffff:127.0.0.1]/", "https://localhost/", "https://localhost./",
    "https://a.localhost/", "https://printer.local/", "https://metadata.google.internal/", "https://intranet/",
  ]) await refused(open.read(url, never), "not_allowed", /private/);
  await refused(open.read("https://example.com:8443/", never), "not_allowed", /port/);
  await refused(open.read("https://user:pw@example.com/", never), "bad_request", /password/);
  for (const url of ["ftp://example.com/", "file:///etc/passwd", "https://", "", `https://a.ca/${"x".repeat(3000)}`]) {
    await refused(open.read(url, never), "bad_request");
  }
  await refused(guarded([]).read("https://example.com/", never), "offline");
  const unknown = createBrowserReader({ resolve: async () => { throw new Error("ENOTFOUND"); } });
  await refused(unknown.read("https://example.com/", never), "offline", /found/);
});

test("http becomes https, also after a redirect, and each step is checked", async () => {
  const asked = [];
  const reader = guarded(["93.184.216.34"], async (url) => {
    asked.push(url);
    return asked.length === 1 ? answer("", { location: "http://example.com/next" }, 301) : answer("<p>ok</p>");
  });
  assert.equal((await reader.read("http://example.com/", never)).url, "https://example.com/next");
  assert.deepEqual(asked, ["https://example.com/", "https://example.com/next"]);

  for (const [location, code] of [["https://169.254.169.254/latest", "not_allowed"], ["https://[::1]/", "not_allowed"], ["https://example.com:22/", "not_allowed"], ["file:///etc/passwd", "bad_request"], ["https://u:p@example.com/", "bad_request"]]) {
    let calls = 0;
    const sent = guarded(["93.184.216.34"], async () => (calls++, answer("", { location }, 302)));
    await refused(sent.read("https://example.com/", never), code);
    assert.equal(calls, 1, location);
  }
  let turn = 0;
  const moving = createBrowserReader({
    resolve: async () => (turn++ === 0 ? ["93.184.216.34"] : ["127.0.0.1"]),
    fetch: async () => answer("", { location: "/again" }, 302),
  });
  await refused(moving.read("https://example.com/", never), "not_allowed", /private/);

  const badCertificate = guarded(["93.184.216.34"], async () => {
    throw Object.assign(new Error("x"), { code: "DEPTH_ZERO_SELF_SIGNED_CERT" });
  });
  await refused(badCertificate.read("http://example.com/", never), "not_allowed", /secure/);
});

test("keeps titles, lists and tables, drops what is not the page", () => {
  const { title, text } = htmlToText(`<!doctype html><html><head><title> Le
    budget </title><style>p{}</style></head><body><nav><ul><li>Menu</li></ul></nav><!-- <p>no</p> -->
    <main><h1>Le <em>budget</em></h1><h2></h2><p>Un <a href="https://x.ca">lien</a>, 2&nbsp;$ &amp; plus.<br>Suite
    <p>Deux<div hidden>caché</div><span style="display : none">x</span><p aria-hidden=true>y</p>
    <ul><li>un<li><p>deux</p><ol start=3><li>a</li><li>b</li></ol></li></ul>
    <table><thead><tr><th>Mois<th>Total<tbody><tr><td>Mai</div><td><p>1|2</p></table>
    <pre>  a
  b</pre><form><label>Nom</label><input></form><svg><title>icon</title><path/></svg></main>
    <script>if (a < b) "</p>"</script><footer>Droits</footer>${"<p>Encore un paragraphe de texte.</p>".repeat(6)}</body>`);
  assert.equal(title, "Le budget");
  assert.ok(text.startsWith([
    "# Le budget", "", "Un lien, 2\u00a0$ & plus.", "Suite", "", "Deux", "", "- un", "- deux", "  3. a", "  4. b", "",
    "| Mois | Total |", "| --- | --- |", "| Mai | 1\\|2 |", "", "```", "  a", "  b", "```", "", "Encore",
  ].join("\n")), text);
  assert.doesNotMatch(text, /Menu|caché|Nom|icon|Droits|<|no\b/);
});

test("a page laid out with tables or inside one form is still read", () => {
  assert.equal(htmlToText("<table><tr><td>Menu<td><h1>T</h1><p>a</p><p>b</p></table>").text, "Menu\n\n# T\n\na\n\nb");
  const form = htmlToText("<form><h1>Avis</h1><p>Le bureau est fermé.</p><button>Ok</button></form>").text;
  assert.equal(form, "# Avis\n\nLe bureau est fermé.");
});

test("decodes entities and drops unseen characters", () => {
  assert.equal(decodeEntities("&eacute;&#233;&#xE9;&#150;&hellip;&AMP;&amp &unknown; &copy=1 &#0;&#xD800;"), "ééé–…&& &unknown; &copy=1 \ufffd\ufffd");
  assert.equal(htmlToText("<p>a\u200b\u202eb\u{e0041}&lt;b&gt;</p>").text, "ab<b>");
});

test("any white space between two words is one space, and a hard space stays", () => {
  assert.equal(htmlToText("<p>a b\tc\nd \n\t e\n f\f\fg  h \u00a0 i\u00a0j</p>").text, "a b c d e f g h \u00a0 i\u00a0j");
});

test("caps the text", () => {
  const { text } = htmlToText("<p>été</p>".repeat(100_000));
  assert.ok(Buffer.byteLength(text) <= MAX_TEXT_BYTES);
  assert.ok(text.endsWith("[…]") && !text.includes("\ufffd"));
});

test("hostile pages take a time that follows their size, not its square", () => {
  const fill = (piece, head = "") => (size) => head + piece.repeat(Math.floor(size / piece.length));
  const half = (a, b, head = "") => (size) => head + a.repeat(size / 2 / a.length) + b.repeat(size / 2 / b.length);
  const cases = {
    lt: fill("<"), comments: fill("<!--"), comments2: fill("<!-- --"), open: fill("<div>"), quotes: fill('<a b="'), attributes: fill(" a", "<p"),
    scripts: fill("</script", "<script>"), scripts2: fill("<script>"), ends: half("<div>", "</p>"), strays: half("<b>", "</i>"),
    blocked: half("<td>", "</div>"), items: half("<div>", "<li></li>"), listItems: half("<ul><li>", "<li>"), tables: fill("<table><tr><td>"), cells: fill("<td>", "<table>"),
    paragraphs: half("<i>", "<div></div>", "<p>"), spaces: fill(" "), spaced: fill(" \u00a0"), entities: fill("&"), entity: fill("a", "&"), headings: fill("<h1>"),
    empties: fill("<h1></h1>"), styles: fill(" ;", '<p style="'), titles: fill("<title>"), breaks: fill("<br>"), lists: fill("<ol>"),
    deepText: fill("<ul><li>a"), closing: fill("</"), spanCells: fill("<td colspan=20>", "<table>"),
  };
  // Time of the processor, not of the clock: a busy computer must not fail this test.
  const cost = (html) => {
    const start = process.cpuUsage();
    htmlToText(html);
    const { user, system } = process.cpuUsage(start);
    return Math.round((user + system) / 1000);
  };
  // One slow moment of the computer is not the reader: the least of five runs counts, and one is enough when it is short.
  const least = (html, enough) => {
    let best = Infinity;
    for (let run = 0; run < 5 && best > enough; run += 1) best = Math.min(best, cost(html));
    return best;
  };
  for (const [name, page] of Object.entries(cases)) {
    let before = least(page(3 * 2 ** 16), 0);
    // Four times the page: about 4 times the time when all is well, 16 times when each piece looks at all the others.
    for (const size of [3 * 2 ** 18, 3 * 2 ** 20]) {
      // Under 100 ms there is nothing to compare with. The next size tells.
      const limit = before < 100 ? 20_000 : 8 * before;
      const took = least(page(size), size === 3 * 2 ** 20 ? limit : 0);
      assert.ok(took < limit, `${name}: ${before} ms, then ${took} ms for four times the page`);
      before = took;
    }
  }
});
