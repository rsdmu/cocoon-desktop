// A question that follows another does not read the same files again.
import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { zipSync } from "fflate";
import { load } from "./_dist.mjs";

const { createOpener } = await load("services/files/open.js");
const { createReadings } = await load("services/files/readings.js");

describe("files read again", () => {
  /** An opener whose reader counts what it reads. */
  const counting = (fails = () => false) => {
    const seen = [];
    const kept = [];
    const office = {
      openSource: async (bytes) => {
        seen.push(String(bytes));
        if (fails(seen.length)) throw new Error("no");
        return { pages: [{ number: 1, text: String(bytes), ocr: false }], fields: [], warnings: [] };
      },
      openSheet: async (bytes) => {
        seen.push(bytes.length);
        return { sheets: [], warnings: [] };
      },
    };
    return { ...createOpener({ grants: {}, stash: { keep: (...one) => kept.push(one) }, office }), seen, kept };
  };
  const words = (read) => read.content.pages[0].text;

  it("are read once, by what they hold, also when two ask at the same time", async () => {
    const { parse, seen } = counting();
    const [one, two] = await Promise.all([1, 2].map(() => parse("a.pdf", Buffer.from("first"), false)));
    assert.deepEqual([words(one), words(two), seen], ["first", "first", ["first"]]);
    assert.equal(words(await parse("a.pdf", Buffer.from("changed"), true)), "changed");
    assert.equal(words(await parse("a.pdf", Buffer.from("first"), true)), "first");
    assert.deepEqual(seen, ["first", "changed"]);
  });

  it("are given as they are in the file, whatever was done to them before", async () => {
    const { parse } = counting();
    const one = await parse("a.pdf", Buffer.from("first"), true);
    one.content.pages[0].text = "edited";
    assert.equal(words(await parse("a.pdf", Buffer.from("first"), false)), "first");
  });

  it("are read again after a failure", async () => {
    const { parse, seen } = counting((count) => count === 1);
    await assert.rejects(parse("a.pdf", Buffer.from("first"), false));
    assert.equal(words(await parse("a.pdf", Buffer.from("first"), false)), "first");
    assert.equal(seen.length, 2);
  });

  it("keep their original also when they are not read again", async () => {
    const { parse, kept } = counting();
    const csv = Buffer.from("a,b\n1,2\n");
    await parse("a.csv", csv, false);
    assert.equal(kept.length, 0);
    await parse("a.csv", csv, true);
    assert.deepEqual(kept, [[csv, ".csv"]]);
    await parse("a.pdf", Buffer.from("first"), true);
    assert.equal(kept.length, 1);
  });

  it("are read again under another name, which says how to read them", async () => {
    const { parse, seen } = counting();
    await parse("a.pdf", Buffer.from("first"), false);
    await parse("a.png", Buffer.from("first"), false);
    assert.equal(seen.length, 2);
  });

  it("are kept when they are light, or when only their words are", async () => {
    const { parse, seen } = counting();
    const heavy = Buffer.alloc(2 * 1024 * 1024 + 1, "a");
    for (let i = 0; i < 2; i += 1) await parse("a.pdf", heavy, false);
    assert.equal(seen.length, 1);
    const [one, two] = [await parse("a.txt", heavy, false), await parse("a.txt", heavy, false)];
    one.content.blocks[0].runs[0].text = "edited";
    assert.notEqual(two.content.blocks[0].runs[0].text, "edited");
    // Of two sheets asked for twice each, only the light one is kept.
    const sheet = (bytes) => Buffer.from(zipSync({ "xl/media/photo.png": new Uint8Array(bytes) }, { level: 0 }));
    for (const bytes of [10, heavy.length].map(sheet)) for (let i = 0; i < 2; i += 1) await parse("a.xlsx", bytes, false);
    assert.deepEqual(seen.slice(1).map((size) => size > heavy.length), [false, true, true]);
  });

  it("leave the memory: the oldest when a ninth comes, all of them after some minutes", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const readings = createReadings();
      const read = [];
      const ask = (key) => readings(key, async () => { read.push(key); return key; });
      for (const key of ["1", "2", "3", "4", "5", "6", "7", "8", "1", "9", "1", "2"]) await ask(key);
      assert.deepEqual(read, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "2"]);
      mock.timers.tick(9 * 60_000);
      await ask("1");
      mock.timers.tick(9 * 60_000);
      await ask("1");
      assert.equal(read.length, 10);
      mock.timers.tick(10 * 60_000);
      await ask("1");
      assert.equal(read.length, 11);
    } finally {
      mock.timers.reset();
    }
  });
});
