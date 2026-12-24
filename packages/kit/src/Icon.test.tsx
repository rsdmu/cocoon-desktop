import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Icon } from "./Icon.js";
import { Mark, Pixels, Wordmark } from "./Pixels.js";
import { ICON_NAMES, drawing } from "./icons.js";

describe("Icon", () => {
  it("draws every name, each in its own way, and is never read out", () => {
    const shapes = ICON_NAMES.map((name) => JSON.stringify(drawing(name)));
    expect(new Set(shapes).size).toBe(ICON_NAMES.length);
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
      expect(container.querySelector("path")?.getAttribute("d")).toMatch(/^M/);
      expect(container.innerHTML).not.toContain("NaN");
      unmount();
    }
  });
});

describe("Pixels", () => {
  it("light nine squares, each at its turn, and speak only when named", () => {
    const { container, rerender } = render(<Pixels />);
    const turns = [...container.querySelectorAll("i")].map((pixel) => pixel.style.getPropertyValue("--turn"));
    expect(turns.sort()).toEqual(["0", "1", "2", "3", "4", "5", "6", "7", "8"]);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    rerender(<Pixels label="Reading" />);
    expect(container.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe("Reading");
  });

  it("draw the mark and its word", () => {
    const { container } = render(<><Mark cell={3} waiting /><Wordmark /></>);
    expect(container.querySelector("svg")?.getAttribute("width")).toBe("33");
    expect(container.querySelector(".ct-mark-waiting")).toBeTruthy();
    expect(container.querySelector(".ct-wordmark")?.textContent).toBe("Cocoon");
  });
});
