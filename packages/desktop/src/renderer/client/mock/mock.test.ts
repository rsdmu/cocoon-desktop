import { applyDocOps } from "@cocoon/shared";
import { describe, expect, it } from "vitest";
import { MockClient } from "./client.js";
import { fixtures } from "./state.js";

describe("the invented office", () => {
  it.each(["en", "fr"] as const)("holds together in %s", (locale) => {
    const { app, details, docs, changeSets } = fixtures(locale);
    expect(details).toHaveLength(6);
    expect(app.plugins).toHaveLength(6);
    expect(new Set(app.connectors.map((one) => one.state))).toEqual(new Set(["on", "signing_in", "off"]));
    const ids = new Set(docs.map((one) => one.id));
    for (const detail of details) for (const one of detail.docs) expect(ids.has(one.id)).toBe(true);
    for (const set of changeSets) {
      const doc = docs.find((one) => one.id === set.docId)!;
      expect(() => applyDocOps(doc.content, set.changes.map((one) => one.op))).not.toThrow();
    }
  });

  it("writes sheet totals that the calculation agrees with", () => {
    const { content } = fixtures("fr").docs.find((one) => one.id === "d_budget")!;
    if (content.kind !== "sheet") throw new Error("not a sheet");
    // Any cell written makes everything be calculated again.
    const again = applyDocOps(content, [{ op: "set_cells", sheetId: "sh_notes", cells: [{ row: 5, col: 0, cell: { value: "x" } }] }]);
    if (again.kind !== "sheet") throw new Error("not a sheet");
    const values = (rows: typeof content.sheets[0]["rows"]) => rows.map((row) => row.map((one) => one.value));
    expect(values(again.sheets[0].rows)).toEqual(values(content.sheets[0].rows));
  });

  it("answers a message on each kind of work, and makes a draft when there is none", async () => {
    for (const id of ["s_letter", "s_budget", "s_briefing", "s_reply", "s_report", "s_empty"]) {
      const mock = new MockClient("fr", "full", {}, 0);
      const { assistant } = await mock.send(id, { text: "Plus court" });
      let detail = await mock.session(id);
      for (let i = 0; detail.running && i < 500; i++) detail = await mock.session(id);
      const answer = detail.messages.find((one) => one.id === assistant.id)!;
      expect(answer.status).toBe("done");
      expect(answer.docId).toBeTruthy();
      expect(!!answer.changeSetId).toBe(!["s_report", "s_empty"].includes(id));
      if (answer.changeSetId) {
        const { changeSet } = await mock.settle(answer.docId!, answer.changeSetId, { accept: "all" });
        expect(changeSet.changes.every((one) => one.status === "accepted")).toBe(true);
      }
    }
  });

  it("refuses with words when the assistant is missing or the link is off", async () => {
    await expect(new MockClient("en", "no_model", {}, 0).send("s_empty", { text: "x" })).rejects.toMatchObject({ code: "model_missing" });
    await expect(new MockClient("en", "offline", {}, 0).devices()).rejects.toMatchObject({ code: "offline" });
  });
});
