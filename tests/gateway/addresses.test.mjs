// An address leaves as it was written, or does not leave: never what is left of it.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { device, google, mail, setup } from "./_box.mjs";
import { load } from "./_dist.mjs";

const { addressesIn, addressesOf, badAddressIn } = await load("gateway/engine/addresses.js");
/** What left once the yes was given, and what was said. */
async function sent(email, text = "Send this email") {
  const box = setup({ connectors: [google()] });
  const content = mail();
  Object.assign(content.email, email);
  box.start(content);
  const { assistant } = box.engine.send(box.session.id, { text }, device);
  const off = box.bus.on((event) => {
    if (event.type !== "approval" || event.approval.status !== "pending") return;
    off();
    setTimeout(() => box.approvals.decide(event.approval.id, true), 5);
  });
  const said = (await box.ended(assistant.id)).text;
  const { to, cc, bcc } = box.acted[0]?.payload ?? {};
  return { left: box.acted[0] ? { to, cc, ...(bcc ? { bcc } : {}) } : null, said };
}

describe("an address in the words of a person", () => {
  it("is whole", () => {
    for (const [text, ...people] of [
      ["Write to sean.o'brien@acme.com", "sean.o'brien@acme.com"], ["Écris à sean.o’brien@acme.com", "sean.o'brien@acme.com"], ["Envoie ceci à d'amour@acme.com", "d'amour@acme.com"], ["to first/last@acme.com, a&b@acme.com", "first/last@acme.com", "a&b@acme.com"],
      ["Mon adresse : d'amour@acme.com", "d'amour@acme.com"], ["Email d'amour@acme.com", "d'amour@acme.com"],
      // Signs and words of the sentence are not in it.
      ["l'adresse d'ana@acme.com", "ana@acme.com"], ["je crois qu'ana@acme.com est bonne", "ana@acme.com"], ["'ana@acme.com', *bo@acme.com*, cc/al@acme.com", "ana@acme.com", "bo@acme.com", "al@acme.com"], ["<ana@acme.com>. (bo@acme.com) mailto:al@acme.com?", "ana@acme.com", "bo@acme.com", "al@acme.com"],
    ]) assert.deepEqual([addressesIn(text), badAddressIn(text)], [people, null], text);
  });

  it("is not used in part when it cannot be used", () => {
    for (const [text, bad] of [["Write to andré.roy@acme.com", "andré.roy@acme.com"], ["à ana@acme.québec", "ana@acme.québec"], ["to ana@acme", "ana@acme"], ["to ana@hôtel.ca and bo@acme.com", "ana@hôtel.ca"], ["to bo..roy@acme.com", "bo..roy@acme.com"], ["to ana@", "ana@"]]) assert.deepEqual([addressesIn(text).some((one) => bad.includes(one)), badAddressIn(text)], [false, bad], text);
  });

  it("is found beside another, whatever stands between them", () => {
    for (const sign of ["/", "&", "|", " / ", " & ", ",", ";", " ; ", "\n", "+", "><", ") (", " et ", " and ", "//", " | "]) assert.deepEqual(addressesIn(`Send this to ana@acme.com${sign}bo@acme.com now`), ["ana@acme.com", "bo@acme.com"], JSON.stringify(sign));
    assert.deepEqual([badAddressIn("to ana @ acme.com"), badAddressIn("2 lamps @ 5 $, says @marie")], ["ana @ acme.com", null]);
  });

  it("in « To », each one counts", () => {
    for (const entry of ["Ana <ana@acme.com>, bo@acme.com", "bo@acme.com, Ana <ana@acme.com>", "Ana <ana@acme.com> bo@acme.com", "ana@acme.com/bo@acme.com", "ana@acme.com & bo@acme.com", "Ana <ana@acme.com>; Bo <bo@acme.com>"]) assert.deepEqual([addressesOf([entry]).people.toSorted(), addressesOf([entry]).bad], [["ana@acme.com", "bo@acme.com"], null], entry);
    assert.deepEqual(addressesOf(["Sean O'Brien <sean.o'brien@acme.com>", '"Roy, Ana" <ana@acme.com>', "bo@acme.com, al@acme.com", "zoe=x@acme.com", ""]), { people: ["sean.o'brien@acme.com", "ana@acme.com", "bo@acme.com", "al@acme.com", "zoe=x@acme.com"], bad: null });
    // The name may hold the address of before.
    assert.deepEqual(addressesOf(["bob@old.com <bob@new.com>"]).people, ["bob@new.com"]);
    for (const entry of ["Marie", "andré@acme.com", "Marie <marie>", "bo@acme.com, Marie", "Ana <ana@acme.com>, André <andré@acme.com>", "Ana <ana@acme.com> and Bo"]) assert.notEqual(addressesOf([entry]).bad, null, entry);
  });
});

describe("an email that leaves", () => {
  it("goes to the very addresses of its « To » and « Cc »", async () => {
    const { left } = await sent({ to: ["Sean O'Brien <sean.o'brien@acme.com>", "bo@acme.com, al@acme.com"], cc: ["d'amour@acme.com"] });
    assert.deepEqual(left, { to: ["sean.o'brien@acme.com", "bo@acme.com", "al@acme.com"], cc: ["d'amour@acme.com"] });
    assert.deepEqual((await sent({}, "Envoie ce courriel à sean.o’brien@acme.com, cci d'amour@acme.com")).left, { to: ["sean.o'brien@acme.com"], cc: [], bcc: ["d'amour@acme.com"] });
  });

  it("stays when one of them cannot be used, and says which", async () => {
    for (const [email, text] of [[{ to: ["andré.roy@acme.com"] }], [{ cc: ["andré.roy@acme.com"] }], [{ to: ["bo@acme.com", "andré.roy@acme.com"] }], [{}, "Send this email to andré.roy@acme.com"]]) {
      const { left, said } = await sent(email, text);
      assert.equal(left, null);
      assert.match(said, /cannot send to “andré\.roy@acme\.com”/);
    }
    assert.match((await sent({ cc: ["Marie"] })).said, /cannot send to “Marie”/);
    assert.match((await sent({ to: ["Marie"] })).said, /no valid address yet/);
  });

  it("has no place for a hidden copy before it leaves: nobody is put in « To » for it", async () => {
    for (const [text, says] of [["Add bo@acme.com in bcc", /“Send this email, bcc bo@acme\.com”/], ["Ajoute bo@acme.com en copie cachée", /cci bo@acme\.com/]]) {
      const box = setup();
      const doc = box.start(mail());
      const m = await box.ask(text);
      assert.match(m.text, says);
      assert.deepEqual([box.docs.get(doc.id).content.email.to, m.changeSetId], [mail().email.to, undefined]);
    }
  });
});
