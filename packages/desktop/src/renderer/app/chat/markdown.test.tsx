import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Markdown, plainText, safeLink } from "./markdown.js";

// A machine that builds at the same time is slow; the time is not what is tested.
vi.setConfig({ testTimeout: 30_000 });

afterEach(cleanup);
const html = (text: string, streaming = false) => render(<Markdown text={text} streaming={streaming} />).container.firstElementChild!;

describe("Markdown", () => {
  it("draws paragraphs, bold, italic and code", () => {
    const el = html("One **bold** and *soft*, `a*b*c`.\n\nTwo snake_case_name.");
    expect(el.querySelectorAll("p").length).toBe(2);
    expect(el.querySelector("strong")!.textContent).toBe("bold");
    expect(el.querySelector("em")!.textContent).toBe("soft");
    expect(el.querySelector("code")!.textContent).toBe("a*b*c");
    expect(el.textContent).toContain("snake_case_name");
  });

  it("draws nested lists and keeps the first number", () => {
    const el = html("3. three\n   - in\n   - side\n4. four");
    expect(el.querySelector("ol")!.getAttribute("start")).toBe("3");
    expect(el.querySelectorAll("ol > li").length).toBe(2);
    expect(el.querySelectorAll("ol > li > ul > li").length).toBe(2);
  });

  it("draws a table, with short rows filled", () => {
    const el = html("| Item | Cost |\n|---|---:|\n| Rent | 1 200 |\n| Food |");
    expect(el.querySelectorAll("th").length).toBe(2);
    expect(el.querySelectorAll("tbody td").length).toBe(4);
    expect((el.querySelectorAll("td")[1] as HTMLElement).style.textAlign).toBe("right");
  });

  it("never makes HTML, an image or a link that is not https", () => {
    const el = html('<img src=x onerror=alert(1)> <script>x</script> ![words](https://a.test/p.png) [press](javascript:alert(1)) [old](http://a.test) [trap](https://bank.com@evil.test)');
    expect(el.querySelector("img, script, a")).toBeNull();
    expect(el.textContent).toContain("<script>");
    expect(el.textContent).toContain("words");
    expect(el.textContent).toContain("press");
  });

  it("says the host of a link beside its words", () => {
    const el = html("See [the guide](https://example.org/a).");
    const link = el.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://example.org/a");
    expect(link.rel).toContain("noopener");
    expect(el.textContent).toBe("See the guide (example.org).");
  });

  it("does not jump while the words come", () => {
    expect(html("A **bol", true).querySelector("strong")!.textContent).toBe("bol");
    expect(html("| Item | Co", true).querySelector("table")).not.toBeNull();
    expect(html("```\nlet a", true).querySelector("pre")!.textContent).toBe("let a");
  });

  it("stays fast on hostile text", () => {
    const start = performance.now();
    for (const text of ["*a ".repeat(4000), "[".repeat(8000), "**".repeat(4000), "> ".repeat(3000), "`".repeat(5000), "|-".repeat(4000) + "\n|" + "-|".repeat(4000) + "x"]) html(text);
    expect(performance.now() - start).toBeLessThan(3000);
  });

  it("gives plain words to a screen reader", () => {
    expect(plainText("## Title\n\n**Bold** and [link](https://a.test)\n\n| A | B |\n|---|---|\n| 1 | 2 |")).not.toMatch(/[*#|]|https|---/);
    expect(safeLink("nonsense")).toBeNull();
  });
});
