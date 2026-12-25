import { beforeEach, describe, expect, it } from "vitest";
import type { Connector, Plugin } from "@cocoon/shared";
import { composerWords } from "../../../i18n/composer.js";
import { translate } from "../../../i18n/index.js";
import { commandGroups, excerpt, mentionGroups } from "./choices.js";
import { changeDraft, clearDraft, readDraft } from "./drafts.js";
import { findTrigger, followTrigger, matches, webAddress, withoutTrigger } from "./trigger.js";

const t = translate(composerWords, "en");

describe("the signs « @ » and « / »", () => {
  it("opens at a sign that starts a word, not inside a courriel address or a fraction", () => {
    expect(findTrigger("see @rep", 8)).toEqual({ kind: "mention", start: 4, query: "rep" });
    expect(findTrigger("a@b.ca", 6)).toBeNull();
    expect(findTrigger("/sum", 4)).toEqual({ kind: "command", start: 0, query: "sum" });
    expect(findTrigger("and/or", 6)).toBeNull();
    expect(findTrigger("say 1 /2", 8)).toBeNull();
  });

  it("goes on through spaces and ends when the sign is gone or the line breaks", () => {
    const open = { kind: "mention", start: 4, query: "" } as const;
    expect(followTrigger(open, "see @annual report", 18)?.query).toBe("annual report");
    expect(followTrigger(open, "see ", 4)).toBeNull();
    expect(followTrigger(open, "see @a\nb", 8)).toBeNull();
  });

  it("takes the sign and its query out of the words, and one space only", () => {
    expect(withoutTrigger("see @rep now", { kind: "mention", start: 4, query: "rep" })).toEqual({ text: "see now", caret: 4 });
  });

  it("finds names without their accents", () => {
    expect(matches("Procès-verbal été.docx", "ete proces")).toBe(true);
    expect(matches("Budget", "x")).toBe(false);
  });

  it("knows an address of the web from the name of a file", () => {
    expect(webAddress("quebec.ca/budget")?.href).toBe("https://quebec.ca/budget");
    expect(webAddress("report.docx")).toBeNull();
    expect(webAddress("javascript:alert(1)")).toBeNull();
    expect(webAddress("hello")).toBeNull();
  });
});

const connector = (id: Connector["id"], state: Connector["state"]): Connector => ({
  id, state, name: id, description: { en: "", fr: "" }, readOnly: true, capabilities: [], hosts: [],
});

describe("what the lists hold", () => {
  const base = { docs: [], grants: [], canPick: false, t };

  it("reads a page only while the browser is connected, and says « Turn on » for what is off", () => {
    const on = mentionGroups({ ...base, query: "quebec.ca", connectors: [connector("browser", "on")] });
    expect(on[0].options[0].act).toMatchObject({ do: "attach", attachment: { connectorId: "browser", query: "https://quebec.ca/" } });
    expect(mentionGroups({ ...base, query: "quebec.ca", connectors: [connector("browser", "off")] })).toEqual([]);
    const off = mentionGroups({ ...base, query: "", connectors: [connector("microsoft_365", "off")] });
    expect(off[0].options[0]).toMatchObject({ hint: "Turn on", act: { do: "connect", connectorId: "microsoft_365" } });
  });

  it("shows the commands of the plugins that are on, for this kind of work", () => {
    const words = (en: string) => ({ en, fr: en });
    const plugin = (id: string, enabled: boolean): Plugin => ({
      id, enabled, source: "bundled", state: enabled ? "ready" : "off", tools: [], settingsValues: {}, installedAt: "",
      manifest: {
        manifestVersion: 1, id, name: words(id), version: "1", description: words(""), author: "", license: "",
        permissions: { network: [], files: "none", externalActions: [] },
        commands: [
          { id: "a", title: words("Shorten"), description: words(""), prompt: words(""), appliesTo: ["text"] },
          { id: "b", title: words("Total"), description: words(""), prompt: words(""), appliesTo: ["sheet"] },
        ],
      },
    });
    const groups = commandGroups({ query: "", plugins: [plugin("one", true), plugin("two", false)], kind: "sheet", pages: true, say: (w) => w.en, t });
    expect(groups.map((group) => group.options.map((option) => option.label))).toEqual([["Total"], ["Manage plugins"]]);
    const away = commandGroups({ query: "", plugins: [plugin("one", true)], kind: "sheet", pages: false, say: (w) => w.en, t });
    expect(away.map((group) => group.options.map((option) => option.label))).toEqual([["Total"]]);
  });

  it("cuts what is selected on one line", () => {
    expect(excerpt("one\n two", 20)).toBe("one two");
    expect(excerpt("a".repeat(60), 10)).toBe(`${"a".repeat(9)}…`);
  });
});

describe("a draft", () => {
  beforeEach(() => clearDraft("s1"));

  it("is kept for its conversation, without the files that are not uploaded", () => {
    changeDraft("s1", () => ({ text: "hello", items: [
      { key: "a", name: "a.pdf", part: 0.4, file: new File(["x"], "a.pdf") },
      { key: "b", name: "b.pdf", attachment: { kind: "upload", uploadId: "u", name: "b.pdf" } },
    ] }));
    const kept = JSON.parse(sessionStorage.getItem("cocoon.draft.s1")!);
    expect(kept.text).toBe("hello");
    expect(kept.items.map((item: { key: string }) => item.key)).toEqual(["b"]);
    expect(readDraft("s2").text).toBe("");
    clearDraft("s1");
    expect(sessionStorage.getItem("cocoon.draft.s1")).toBeNull();
  });
});
