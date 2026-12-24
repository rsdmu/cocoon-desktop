import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IconButton } from "./IconButton.js";
import { KeyHint, Tooltip } from "./Tooltip.js";
import { placeTip } from "./behaviour/tips.js";

/** jsdom has no PointerEvent with a type of pointer. */
function point(on: Element, type: string, pointerType = "mouse") {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(on, event);
}
const layer = () => document.querySelector(".ct-tip");
const shown = () => layer()?.classList.contains("ct-tip-on") ?? false;
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 100, 32, 32));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("IconButton", () => {
  it("has a name with its count, and presses", () => {
    const press = vi.fn();
    render(<IconButton icon="bell" label="Changes" count={3} pressed onPress={press} />);
    const button = screen.getByRole("button", { name: "Changes, 3" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("closed, says why in the name's place, and takes no press", () => {
    const press = vi.fn();
    render(<IconButton icon="undo" label="Undo" why="Nothing to undo" onPress={press} />);
    const button = screen.getByRole("button", { name: "Undo" });
    fireEvent.click(button);
    expect(press).not.toHaveBeenCalled();
    expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("Nothing to undo");
    point(button, "pointerover");
    pass(300);
    expect(layer()?.textContent).toBe("Nothing to undo");
  });
});

describe("Tooltip", () => {
  it("shows after 300 ms of hover, hides on Escape and when the pointer leaves", () => {
    render(<><IconButton icon="close" label="Close" /><p>Elsewhere</p></>);
    const button = screen.getByRole("button");
    point(button, "pointerover");
    pass(290);
    expect(shown()).toBe(false);
    pass(10);
    expect(shown()).toBe(true);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(shown()).toBe(false);
    pass(1000);
    point(screen.getByText("Elsewhere"), "pointerover");
    point(button, "pointerover");
    pass(300);
    expect(shown()).toBe(true);
    point(screen.getByText("Elsewhere"), "pointerover");
    expect(shown()).toBe(false);
  });

  it("does not come back on a control just pressed", () => {
    render(<IconButton icon="close" label="Close" />);
    const button = screen.getByRole("button");
    point(button, "pointerover");
    pass(300);
    point(button, "pointerdown");
    point(button.querySelector("svg")!, "pointerover");
    pass(1000);
    expect(shown()).toBe(false);
  });

  it("shows by a long press of a finger, which then presses nothing", () => {
    const press = vi.fn();
    render(<IconButton icon="close" label="Close" onPress={press} />);
    const button = screen.getByRole("button");
    point(button, "pointerdown", "touch");
    pass(500);
    expect(shown()).toBe(true);
    point(button, "pointerup", "touch");
    fireEvent.click(button);
    expect(press).not.toHaveBeenCalled();
    pass(1500);
    expect(shown()).toBe(false);
    point(button, "pointerdown", "touch");
    pass(100);
    point(button, "pointerup", "touch");
    fireEvent.click(button);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("gives its words to a screen reader, and one layer serves the page", () => {
    const { unmount } = render(<><Tooltip text="Only you can see it"><button>Private</button></Tooltip><IconButton icon="add" label="Add" /></>);
    expect(screen.getByRole("button", { name: "Private" }).getAttribute("aria-description")).toBe("Only you can see it");
    expect(document.querySelectorAll(".ct-tip")).toHaveLength(1);
    unmount();
    expect(layer()).toBeNull();
  });

  it("never covers its control", () => {
    const tip = { width: 120, height: 24 };
    const view = { width: 400, height: 300 };
    const spots = [[0, 0], [368, 0], [0, 268], [368, 268], [180, 130]];
    for (const [x, y] of spots) {
      for (const side of ["top", "bottom", "left", "right"] as const) {
        const at = placeTip(new DOMRect(x, y, 32, 32), tip, view, side);
        const apart = at.left >= x! + 32 || at.left + tip.width <= x! || at.top >= y! + 32 || at.top + tip.height <= y!;
        expect(apart).toBe(true);
        expect(at.left >= 0 && at.top >= 0 && at.left + tip.width <= view.width && at.top + tip.height <= view.height).toBe(true);
      }
    }
  });

  it("draws the keys of this computer", () => {
    render(<KeyHint keys="Mod+S" />);
    expect(["⌘S", "Ctrl+S"]).toContain(document.querySelector("kbd")?.textContent);
  });
});
