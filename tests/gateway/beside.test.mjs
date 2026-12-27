// With a letter or an email open: what is made beside it, and what is changed in it.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { letter, mail } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { decideJob } = await load("gateway/engine/intent.js");

describe("a wish, with a letter open", () => {
  for (const [request, job] of [
    ["We need a flyer for the bake sale", "write"],
    ["J’ai besoin d’une carte pour Léa", "write"],
    ["Il me faut une annonce pour le journal", "write"],
    ["I need a verse at the end of this letter", "edit_text"],
    ["Make it warmer, I need a card for my aunt", "edit_text"],
    ["I need the date of the visit", "answer"],
    ["Do we need a sign for the gate?", "answer"],
    ["Turn the costs into a table", "edit_text"],
    ["Transforme les étapes en liste", "edit_text"],
  ]) it(`${request} → ${job}`, () => { for (const content of [letter, mail()]) assert.equal(decideJob({ text: request, doc: { content }, attachments: [] }), job); });
});
