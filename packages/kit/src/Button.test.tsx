import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Button } from "./Button.js";

const hold = { how: "Hold, or press twice", again: "Press again" };
const pointer = (type: string) => new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Button", () => {
  it("presses once, and is not a submit by default", () => {
    const press = vi.fn();
    render(<Button onPress={press}>Save</Button>);
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("type")).toBe("button");
    fireEvent.click(button);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("at work keeps the focus and its words, and takes no second press nor submit", () => {
    const press = vi.fn();
    const submit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    const { rerender } = render(<form onSubmit={submit}><Button type="submit" onPress={press}>Save</Button></form>);
    const button = screen.getByRole("button", { name: "Save" });
    button.focus();
    rerender(<form onSubmit={submit}><Button type="submit" busy onPress={press}>Save</Button></form>);
    fireEvent.click(button);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.textContent).toBe("Save");
    expect(press).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("closed, says why and stays in reach", () => {
    const press = vi.fn();
    render(<Button why="2 to settle" onPress={press}>Submit</Button>);
    const button = screen.getByRole("button", { name: "Submit" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("2 to settle");
    fireEvent.click(button);
    expect(press).not.toHaveBeenCalled();
  });

  it("does not write the reason twice when the page says it", () => {
    render(<><p id="said">Choose a file</p><Button why="Choose a file" aria-describedby="said">Open</Button></>);
    expect(screen.getAllByText("Choose a file")).toHaveLength(1);
    expect(screen.getByRole("button").getAttribute("aria-describedby")).toBe("said");
  });

  it("shows the past word 1.6 s", () => {
    const { rerender } = render(<Button past="Saved">Save</Button>);
    rerender(<Button past="Saved" done>Save</Button>);
    expect(screen.getByRole("status").textContent).toBe("Saved");
    expect(screen.getByRole("button", { name: "Saved" })).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1600));
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("never lets a measure go back", () => {
    const { rerender, container } = render(<Button busy progress={0.6}>Send</Button>);
    rerender(<Button busy progress={0.2}>Send</Button>);
    expect(container.querySelector(".ct-button-percent")?.textContent).toMatch(/^60/);
  });

  it("runs its row of pixels at work, and only then", () => {
    const { rerender, container } = render(<Button>Send</Button>);
    expect(container.querySelector(".ct-button-work")).toBeNull();
    rerender(<Button busy>Send</Button>);
    expect(container.querySelector(".ct-button-work:not(.ct-button-work-known)")).toBeTruthy();
    rerender(<Button busy progress={0.4}>Send</Button>);
    expect((container.querySelector(".ct-button-work-known") as HTMLElement).style.getPropertyValue("--done")).toBe("0.4");
  });

  it("is a link with an address, and a closed link leads nowhere", () => {
    const { rerender } = render(<Button href="/home">Open</Button>);
    expect(screen.getByRole("link", { name: "Open" }).getAttribute("href")).toBe("/home");
    rerender(<Button href="/home" why="Not yet">Open</Button>);
    const link = screen.getByRole("link", { name: "Open" });
    expect(link.hasAttribute("href")).toBe(false);
    expect(link.tabIndex).toBe(0);
  });

  it("held 0.9 s, acts once, and the click that follows presses nothing", () => {
    const press = vi.fn();
    render(<Button hold={hold} onPress={press}>Delete</Button>);
    const button = screen.getByRole("button");
    fireEvent(button, pointer("pointerdown"));
    act(() => void vi.advanceTimersByTime(890));
    expect(press).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(20));
    expect(press).toHaveBeenCalledTimes(1);
    fireEvent(button, pointer("pointerup"));
    fireEvent.click(button);
    act(() => void vi.advanceTimersByTime(2000));
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("pressed twice, acts at the second press but not for a drumming finger", () => {
    const press = vi.fn();
    render(<Button hold={hold} onPress={press}>Delete</Button>);
    const button = screen.getByRole("button");
    fireEvent.click(button);
    expect(screen.getByRole("status").textContent).toBe("Press again. Hold, or press twice");
    act(() => void vi.advanceTimersByTime(200));
    fireEvent.click(button);
    expect(press).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(700));
    fireEvent.click(button);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it("gives up the hold with Escape, and that Escape goes no further", () => {
    const press = vi.fn();
    const outer = vi.fn();
    render(<div onKeyDown={(event) => event.key === "Escape" && outer()}><Button hold={hold} onPress={press}>Delete</Button></div>);
    const button = screen.getByRole("button");
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.keyDown(button, { key: "Escape" });
    act(() => void vi.advanceTimersByTime(2000));
    expect(press).not.toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
  });
});
