import { describe, expect, it } from "vitest";
import { applyDocOps, runsText, type Block, type DocContent, type Slide } from "@cocoon/shared";
import { hitsIn, like, replaceOps, spotsOf } from "./spots.js";

const line = (id: string, ...texts: Array<string | { text: string; bold: true }>): Block =>
  ({ id, type: "paragraph", author: "cocoon", runs: texts.map((one) => (typeof one === "string" ? { text: one } : one)) });
const text = (...blocks: Block[]): DocContent => ({ kind: "text", blocks });
const find = (content: DocContent, query: string, locale: "en" | "fr" = "fr") => hitsIn(spotsOf(content, locale), query, new Map());
const replaced = (content: DocContent, query: string, by: string, locale: "en" | "fr" = "fr") =>
  applyDocOps(content, replaceOps(content, find(content, query, locale), query, by, locale));
const words = (content: DocContent) => (content.kind === "text" ? content.blocks.map((block) => ("runs" in block ? runsText(block.runs) : "")) : []);

describe("find", () => {
  it("does not mind accents, capitals, spaces and curly quotes", () => {
    const content = text(line("a", "L’École est à 1 200 $"));
    for (const query of ["ecole", "l'école", "1 200", "ÉCOLE"]) expect(find(content, query)).toHaveLength(1);
    expect(find(content, "  ")).toHaveLength(0);
  });

  it("keeps to the accents asked when they stand somewhere", () => {
    const content = text(line("a", "Le montant dû est du bureau"));
    expect(find(content, "du").map((hit) => hit.start)).toEqual([18]);
    expect(replaced(content, "du", "de ce")).toMatchObject({ blocks: [{ runs: [{ text: "Le montant dû est de ce bureau" }] }] });
  });
});

describe("replace", () => {
  it("writes over each one, over a change of look too, and keeps the look", () => {
    const content = text(line("a", "The ", { text: "ten", bold: true }, "ant and the tenant"), line("b", "Nobody"));
    const next = replaced(content, "tenant", "owner", "en");
    expect(words(next)).toEqual(["The owner and the owner", "Nobody"]);
    expect(next).toMatchObject({ blocks: [{ author: "user", runs: [{ text: "The " }, { text: "owner", bold: true }, { text: " and the owner" }] }, { author: "cocoon" }] });
  });

  it("takes words away when nothing is put in their place", () => {
    expect(words(replaced(text(line("a", "very very good")), "very ", "", "en"))).toEqual(["good"]);
  });

  it("keeps the capitals of the old words, unless capitals were asked", () => {
    expect(like("Client", "client", "patient")).toBe("Patient");
    expect(like("CLIENT", "client", "patient")).toBe("PATIENT");
    expect(like("client", "client", "Marie")).toBe("Marie");
    expect(like("Client", "Client", "patient")).toBe("patient");
  });

  it("goes in the headings and the cells of a table", () => {
    const content = text({ id: "t", type: "table", headers: ["Nom"], rows: [["Nom court"]], author: "cocoon" });
    expect(replaced(content, "nom", "titre")).toMatchObject({ blocks: [{ headers: ["Titre"], rows: [["Titre court"]] }] });
  });

  it("changes the subject and the words of an email", () => {
    const content: DocContent = { kind: "email", email: { to: ["mardi@example.org"], cc: [], subject: "Mardi", blocks: [line("a", "À mardi")] } };
    expect(replaced(content, "mardi", "jeudi")).toMatchObject({ email: { to: ["mardi@example.org"], subject: "Jeudi", blocks: [{ runs: [{ text: "À jeudi" }] }] } });
  });

  it("changes the names in a chart of a slide, never its figures, and the title of a chart in a sheet", () => {
    const chart = { type: "bar" as const, labels: ["Mars 2025", "Avril"], series: [{ name: "Ventes 2025", values: [2025, 3] }] };
    const slide: Slide = { id: "s", layout: "chart", title: "Plan", bullets: [], notes: "", author: "cocoon", chart };
    expect(replaced({ kind: "slides", slides: [slide] }, "2025", "2026")).toMatchObject({
      slides: [{ chart: { labels: ["Mars 2026", "Avril"], series: [{ name: "Ventes 2026", values: [2025, 3] }] } }],
    });
    const sheet = { id: "f", name: "Budget", rows: [[{ value: "Loyer" }, { value: 40 }]], charts: [{ id: "c", type: "pie" as const, title: "Budget 2025", labelsRange: "A1:A1", valuesRanges: ["B1:B1"] }] };
    expect(replaced({ kind: "sheet", sheets: [sheet] }, "2025", "2026")).toMatchObject({ sheets: [{ rows: [[{ value: "Loyer" }, { value: 40 }]], charts: [{ title: "Budget 2026" }] }] });
  });

  it("changes every line of a slide that is seen, and its notes", () => {
    const slide: Slide = { id: "s", layout: "content", title: "Plan 2025", bullets: ["En 2025"], notes: "2025", author: "cocoon", table: { headers: ["2025"], rows: [] } };
    expect(replaced({ kind: "slides", slides: [slide] }, "2025", "2026")).toMatchObject({
      slides: [{ title: "Plan 2026", bullets: ["En 2026"], notes: "2026", author: "user", table: { headers: ["2025"] } }],
    });
  });
});

describe("in a sheet", () => {
  const sheet = (...row: Array<Record<string, unknown>>): DocContent =>
    ({ kind: "sheet", sheets: [{ id: "f", name: "F", charts: [], rows: [row as never] }] });
  const cells = (content: DocContent) => (content.kind === "sheet" ? content.sheets[0].rows[0] : []);

  it("finds what is calculated and never writes over it", () => {
    const content = sheet({ value: 40 }, { value: 40, formula: "=A1" });
    expect(find(content, "40").map((hit) => hit.spot.fixed)).toEqual([false, true]);
    const next = cells(applyDocOps(content, replaceOps(content, find(content, "40"), "40", "50", "fr")));
    expect(next[0].value).toBe(50);
    expect(next[1].formula).toBe("=A1");
  });

  it("changes an amount as it is shown, and leaves one that is shown rounded", () => {
    const content = sheet({ value: 1200, format: "currency", bold: true }, { value: 1200.004, format: "currency" });
    expect(find(content, "1 200").map((hit) => hit.spot.fixed)).toEqual([false, true]);
    expect(cells(replaced(content, "1 200", "1 300"))[0]).toMatchObject({ value: 1300, format: "currency", bold: true });
  });

  it("leaves the place a value was read in behind", () => {
    const from = { sourcePath: "/a/Roof.pdf", fileName: "Roof.pdf", location: "", excerpt: "" };
    expect(cells(replaced(sheet({ value: "Belair roofs", bold: true, from }), "roofs", "tools"))[0]).toEqual({ value: "Belair tools", bold: true, author: "user" });
  });

  it("keeps a text a text, and reads a date again", () => {
    const next = cells(replaced(sheet({ value: "A0123" }, { value: "2026-03-01", format: "date" }), "0", "1"));
    expect(next[0].value).toBe("A1123");
    expect(replaced(sheet({ value: "A 0123" }), "A ", "")).toMatchObject({ sheets: [{ rows: [[{ value: "0123" }]] }] });
    expect(cells(replaced(sheet({ value: "2026-03-01", format: "date" }), "2026", "2027"))[0]).toMatchObject({ value: "2027-03-01", format: "date" });
  });
});
