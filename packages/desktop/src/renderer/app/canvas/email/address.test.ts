import { expect, it } from "vitest";
import type { Block, Connector } from "@cocoon/shared";
import { addAddresses, bodyFor, isAddress, nameOf, senderOf, splitAddresses } from "./address.js";

it("cuts a pasted list where a person means it", () => {
  expect(splitAddresses('Anne <a@x.ca>; "Roy, Luc" <l@x.ca>, m@x.ca\nz@x.ca')).toEqual(["Anne <a@x.ca>", '"Roy, Luc" <l@x.ca>', "m@x.ca", "z@x.ca"]);
  expect(splitAddresses("a@x.ca b@x.ca")).toEqual(["a@x.ca", "b@x.ca"]);
  expect(nameOf('"Roy, Luc" <l@x.ca>')).toBe("Roy, Luc");
});
it("knows an address", () => {
  expect(["a@x.ca", "a.b+c@mail.x.ca", "Anne <a@x.ca>"].every(isAddress)).toBe(true);
  expect(["a@x", "a", "@x.ca", "a b@x.ca", "a@x..ca", "Anne <a>"].some(isAddress)).toBe(false);
});
it("adds the good ones, keeps the wrong ones apart, never twice", () => {
  expect(addAddresses(["a@x.ca"], "A@X.ca, b@x.ca, nope")).toEqual({ list: ["a@x.ca", "b@x.ca"], added: ["b@x.ca"], wrong: ["nope"], twice: ["A@X.ca"] });
});
it("copies the words safely, with their lists", () => {
  const blocks: Block[] = [
    { id: "1", type: "paragraph", runs: [{ text: "Hi <b>" , bold: true }], author: "user" },
    { id: "2", type: "list_item", ordered: true, indent: 0, runs: [{ text: "one" }], author: "user" },
    { id: "3", type: "list_item", ordered: true, indent: 0, runs: [{ text: "two" }], author: "user" },
  ];
  expect(bodyFor(blocks)).toEqual({ text: "Hi <b>\n\n1. one\n2. two", html: "<p><b>Hi &lt;b&gt;</b></p><ol><li>one</li><li>two</li></ol>" });
});
it("finds an account that may send", () => {
  const one = (state: Connector["state"], enabled: boolean, readOnly = false): Connector => ({ id: "google_workspace", name: "Google", description: { en: "", fr: "" }, state, readOnly, hosts: [], capabilities: [{ id: "send_email", label: { en: "", fr: "" }, access: "write", enabled }] });
  expect(senderOf([one("off", true), one("on", false), one("on", true, true)])).toBeNull();
  expect(senderOf([one("on", true)])?.name).toBe("Google");
});
