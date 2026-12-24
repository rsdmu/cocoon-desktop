import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { calculate } from "../expression.mjs";
import { fromDecimal, toDecimal } from "../number.mjs";
import { convert } from "../units.mjs";
import { addBusinessDays, daysBetween, parseDate, quebecHolidays } from "../dates.mjs";
import { callTool, tools } from "../tools.mjs";

const calc = (text, language) => toDecimal(calculate(text, language)).text;
const conv = (value, from, to) => toDecimal(convert(fromDecimal(value), from, to).value, 6).text;
const run = (name, args) => callTool(tools.find((t) => t.name === name), args);
const tidy = (text) => text.replace(/[\u00a0\u202f]/g, " ");

test("calculates exactly, in the usual order", () => {
  for (const [text, expected] of [
    ["0.1 + 0.2", "0.3"], ["2 + 3 * 4", "14"], ["(2 + 3) * 4", "20"], ["-2^2", "-4"], ["2^3^2", "512"], ["2^-2", "0.25"],
    ["10 / 4", "2.5"], ["1/3", "0.333333333333"], ["7 − 2 × 3 ÷ 6", "6"], ["--3", "3"], ["1/3*3", "1"],
    ["200 + 15%", "230"], ["200 - 15%", "170"], ["15% * 200", "30"], ["5% + 3%", "0.08"],
    ["sqrt(144)", "12"], ["round(2.345; 2)", "2.35"], ["round(-2.5)", "-3"], ["round(1250; -2)", "1300"], ["max(1; 5; 3)", "5"], ["min(4, 2)", "2"],
    ["average(1; 2; 3; 4)", "2.5"], ["somme(1; 2)", "3"], ["mod(-7; 3)", "2"], ["floor(-1.5)", "-2"], ["ceil(1.2)", "2"], ["(-1)^100001", "-1"],
    ["1/10^20", "0.00000000000000000001"], ["2^100", "1267650600228229401496703205376"], ["$1,250.50 * 2", "2501"],
  ]) assert.equal(calc(text), expected, text);
  assert.equal(calc("sqrt(2)").slice(0, 10), "1.41421356");
  assert.equal(calculate("sqrt(2)").exact, false);
});

test("reads commas in one way only, or asks", () => {
  assert.equal(calc("1 234,56 + 1"), "1235.56");
  assert.equal(calc("1\u202f234,56 $ * 2"), "2469.12");
  assert.equal(calc("1,234,567 + 1"), "1234568");
  assert.equal(calc("3,5 * 2"), "7");
  assert.equal(calc("0,125 * 8"), "1");
  assert.equal(calc("1,234 * 2", "en"), "2468");
  assert.equal(calc("1,234 * 2", "fr"), "2.468");
  assert.equal(calc("max(1,5; 1,2)", "fr"), "1.5");
  for (const text of ["1,234 * 2", "max(1,2)"]) assert.throws(() => calc(text), /two ways/, text);
});

test("refuses what is not a calculation, quickly", () => {
  for (const text of ["", "2 +", "(2", "2)", "2 3", "2(3)", "process.exit()", "constructor(1)", "__proto__", "1/0", "sqrt(-1)", "ln(0)", "9^999999999", "9^9^9^9", "(".repeat(500), "2^".repeat(400) + "1", "round(1; 1.5)", "1;2", "sqrt(1;2)", "a=1"]) {
    const start = Date.now();
    assert.throws(() => calculate(text), (e) => Boolean(e.en && e.fr), text);
    assert.ok(Date.now() - start < 500, text);
  }
});

test("converts units", () => {
  assert.equal(conv("1", "mi", "km"), "1.609344");
  assert.equal(conv("100", "lb", "kg"), "45.359237");
  assert.equal(conv("16", "oz", "lb"), "1");
  assert.equal(conv("1000", "pieds carrés", "m²"), "92.90304");
  assert.equal(conv("1", "acre", "ft2"), "43560");
  assert.equal(conv("1", "mi2", "acre"), "640");
  assert.equal(conv("8", "imp_fl_oz", "ml"), "227.3045");
  assert.equal(conv("160", "imp_fl_oz", "imperial gallon"), "1");
  assert.equal(conv("128", "us_fl_oz", "us_gal"), "1");
  assert.equal(conv("27", "ft3", "yd3"), "1");
  assert.equal(conv("212", "F", "C"), "100");
  assert.equal(conv("20", "celsius", "°F"), "68");
  assert.equal(conv("36", "km/h", "m/s"), "10");
  assert.equal(conv("1", "psi", "kPa"), "6.894757");
  assert.throws(() => conv("1", "gallon", "l"), /imp_gal or us_gal/);
  assert.throws(() => conv("1", "ton", "kg"), /two meanings/);
  assert.throws(() => conv("1", "kg", "km"), /same thing/);
  assert.throws(() => conv("0", "parsec", "km"), /not known/);
});

test("knows the holidays of Québec", () => {
  const dates = (year, easter) => quebecHolidays(year, easter).map((h) => h.date);
  assert.deepEqual(dates(2026), ["2026-01-01", "2026-04-03", "2026-05-18", "2026-06-24", "2026-07-01", "2026-09-07", "2026-10-12", "2026-12-25"]);
  assert.deepEqual(dates(2027, "both").slice(1, 4), ["2027-03-26", "2027-03-29", "2027-05-24"]);
  // June 24, 2029 and July 1, 2029 are Sundays.
  assert.ok(dates(2029).includes("2029-06-25") && dates(2029).includes("2029-07-02"));
  // May 25, 2026 is a Monday: the holiday is the one before it.
  assert.ok(!dates(2026).includes("2026-05-25"));
});

test("counts days and business days", () => {
  const between = (a, b, o) => daysBetween(parseDate(a), parseDate(b), o);
  assert.equal(between("2026-01-01", "2027-01-01").days, 365);
  assert.equal(between("2028-02-28", "2028-03-01").days, 2);
  assert.equal(between("2026-06-22", "2026-06-26").businessDays, 3);
  assert.equal(between("2026-06-26", "2026-06-22").businessDays, -3);
  assert.deepEqual([between("2026-06-22", "2026-06-22").days, between("2026-06-22", "2026-06-22").businessDays], [0, 0]);
  const plus = (a, n, o) => addBusinessDays(parseDate(a), n, o).date;
  assert.equal(plus("2026-06-23", 1), "2026-06-25");
  assert.equal(plus("2026-12-24", 5), "2027-01-04");
  assert.equal(plus("2026-06-25", -1), "2026-06-23");
  assert.equal(plus("2026-04-02", 1), "2026-04-06");
  assert.equal(plus("2026-04-02", 1, { easter: "both" }), "2026-04-07");
  assert.equal(plus("2026-04-02", 1, { easter: "easter_monday" }), "2026-04-03");
  assert.equal(plus("2026-03-02", 1, { extra: [parseDate("2026-03-03")] }), "2026-03-04");
  assert.equal(plus("2026-03-07", 0), "2026-03-09");
  for (const bad of ["2026-02-30", "26-01-01", "2026-13-01", "demain"]) assert.throws(() => parseDate(bad), /not a date/);
});

test("answers in English and in French", () => {
  assert.equal(tidy(run("calculate", { expression: "1234.5 * 2", language: "fr" }).content[0].text), "2 469");
  assert.equal(run("calculate", { expression: "10 / 3" }).content[0].text, "≈ 3.333333333333");
  assert.equal(tidy(run("convert_units", { value: 0.1, from: "km", to: "m" }).content[0].text), "0.1 km = 100 m");
  assert.equal(tidy(run("convert_units", { value: -40, from: "C", to: "F", language: "fr" }).content[0].text), "-40 °C = -40 °F");
  assert.equal(tidy(run("convert_units", { value: 1e-7, from: "km", to: "mm" }).content[0].text), "0.0000001 km = 0.1 mm");
  assert.match(run("add_business_days", { date: "2026-06-23", days: 1, language: "fr" }).content[0].text, /jeudi 25 juin 2026 \(2026-06-25\)\. Jours fériés exclus.*Fête nationale/);
  assert.match(run("days_between", { start: "2026-06-23", end: "2026-06-24" }).content[0].text, /1 calendar day, 0 business days/);
  for (const [name, args] of [["calculate", {}], ["calculate", { expression: 3 }], ["calculate", { expression: "1", other: 1 }], ["add_business_days", { date: "2026-01-01", days: 1.5 }], ["add_business_days", { date: "2026-01-01", days: 1e9 }], ["days_between", { start: "2026-01-01", end: "2026-01-02", easter: "no" }]])
    assert.equal(run(name, args).isError, true, JSON.stringify(args));
});

/** Starts the real server, sends lines, gives back what it wrote. */
function talk(chunks) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["server.mjs"], { cwd: fileURLToPath(new URL("..", import.meta.url)) });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, err, messages: out.split("\n").filter(Boolean).map((line) => JSON.parse(line)) }));
    for (const chunk of chunks) child.stdin.write(chunk);
    child.stdin.end();
  });
}
const line = (message) => `${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`;

test("speaks the protocol over stdio", async () => {
  const call = Buffer.from(line({ id: "é", method: "tools/call", params: { name: "calculate", arguments: { expression: "6 × 7" } } }));
  const cut = call.indexOf(0xc3) + 1; // in the middle of a character
  const { code, err, messages } = await talk([
    line({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } } }),
    line({ method: "notifications/initialized" }),
    line({ id: 2, method: "tools/list" }) + line({ id: 3, method: "ping" }),
    call.subarray(0, cut), call.subarray(cut),
    line({ id: 4, method: "tools/call", params: { name: "nope" } }),
    line({ id: 5, method: "constructor" }),
    "{bad\n", "[]\n",
    line({ id: 6, method: "initialize", params: { protocolVersion: "1999-01-01" } }),
  ]);
  assert.equal(code, 0);
  assert.equal(err, "");
  assert.equal(messages.length, 9);
  const byId = (id) => messages.find((m) => m.id === id);
  assert.equal(byId(1).result.protocolVersion, "2025-11-25");
  assert.equal(byId(6).result.protocolVersion, "2025-11-25");
  assert.deepEqual(byId(2).result.tools.map((t) => t.name), ["calculate", "convert_units", "days_between", "add_business_days"]);
  for (const tool of byId(2).result.tools) {
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.inputSchema.type, "object");
  }
  assert.deepEqual(byId(3).result, {});
  assert.equal(byId("é").result.content[0].text, "42");
  assert.equal(byId(4).error.code, -32602);
  assert.equal(byId(5).error.code, -32601);
  assert.deepEqual(messages.filter((m) => m.id === null).map((m) => m.error.code), [-32700, -32600]);
});

test("drops a message that is too long and goes on", async () => {
  const { messages } = await talk(["x".repeat(1_200_000), "y\n", line({ id: 1, method: "ping" })]);
  assert.equal(messages.at(-1).id, 1);
  assert.equal(messages[0].error.code, -32600);
});
