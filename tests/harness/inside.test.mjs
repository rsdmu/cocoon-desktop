// A paragraph that was written again says no more than it did, and ends.
import assert from "node:assert/strict";
import { test } from "node:test";
import { noMore } from "../../packages/harness/dist/recipes/inside.js";

const old = "The pool will be empty on Friday because the pump will be changed. Bring your towels home before then.";

test("a sentence too many that speaks of nothing in the paragraph goes", () => {
  const good = "The pool is empty on Friday while we change the pump. Please bring your towels home first.";
  for (const more of ["We thank you for being so kind!", "Hope all is well with you!"]) {
    assert.equal(noMore(`${good} ${more}`, old, "Make it warmer"), good);
    assert.equal(noMore(`${more} ${good}`, old, "Make it warmer"), good);
  }
  assert.equal(noMore(`${good} We thank you! What a lovely month!`, old, "Make it warmer"), good, "two of them");
  assert.equal(noMore("The pool is empty on Friday. We thank you! What a lovely month!", old, "Make it warmer"), "The pool is empty on Friday. What a lovely month!", "one too many: one goes");
});

test("what looks like it and is not too much stays", () => {
  const stays = (text, request = "Make it warmer", from = old) => assert.equal(noMore(text, from, request), text, text);
  stays("We are changing something. Take everything with you.");
  stays("The pool is empty on Friday. The pump is changed that day. Bring your towels home.");
  stays("The pool is empty on Friday. Bring your towels home. The sauna stays open.", "Make it warmer and mention that the sauna stays open");
  stays("Hello friends! The pool is empty on Friday. Bring your towels home.", "Make it warmer and say hello");
  stays("La piscine sera vide vendredi. Rapportez vos serviettes.", "Rends ça plus chaleureux", "La piscine sera vide vendredi, rapportez vos serviettes.");
});

test("half a sentence goes, unless the paragraph had no end either", () => {
  assert.equal(noMore("The pool is empty on Friday. I ask you formally to bring your", old, "Make it firmer"), "The pool is empty on Friday.");
  assert.equal(noMore("I ask you formally to", old, "Make it firmer"), "");
  assert.equal(noMore("Pool empty on Friday", "The pool is empty on Friday", "Make it shorter"), "Pool empty on Friday");
  for (const end of ["(towels too).", "« serviettes ».", "“towels.”", "towels:"]) assert.equal(noMore(`The pool is empty, take ${end}`, old, "Make it firmer"), `The pool is empty, take ${end}`);
});
