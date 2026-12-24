import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Bar } from "./Bar.js";
import { Chip } from "./Chip.js";
import { Notice } from "./Notice.js";
import { PageHead } from "./PageHead.js";
import { Progress } from "./Progress.js";
import { List, Row } from "./Row.js";
import { SaveMark } from "./SaveMark.js";
import { Skeleton } from "./Skeleton.js";
import { State } from "./State.js";
import { Status } from "./Status.js";
import { Steps } from "./Steps.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const nested = (root: Element) => root.querySelector("button button, a button, button a, a a");

describe("PageHead", () => {
  it("names the page and gives the way back", () => {
    const back = vi.fn();
    render(<PageHead id="t" title="Plugins" back={{ label: "Settings", onPress: back }} end={<button>Add</button>} />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(back).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { level: 1, name: "Plugins" }).id).toBe("t");
  });
});

describe("Row and List", () => {
  it("opens on its press, and an act of its own does not open it", () => {
    const open = vi.fn();
    const remove = vi.fn();
    const { container } = render(<Row title="Letter" line="Yesterday" onPress={open} acts={<button onClick={remove}>Delete</button>} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Letter" }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(nested(container)).toBeNull();
  });

  it("stays in reach when it is closed, says why, and does nothing", () => {
    const open = vi.fn();
    render(<Row title="Folder" href="#there" onPress={open} why="It is not here." />);
    const press = screen.getByRole("button", { name: "Folder" });
    fireEvent.click(press);
    expect(open).not.toHaveBeenCalled();
    expect(press.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(press.getAttribute("aria-describedby")!)?.textContent).toBe("It is not here.");
  });

  it("is a link with an address, and only words without a press", () => {
    render(<List label="Files"><Row title="One" href="#one" chosen /><Row title="Two" />{null}</List>);
    expect(screen.getByRole("link", { name: "One" }).getAttribute("aria-current")).toBe("true");
    expect(screen.queryByRole("button")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Files" })).getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("Chip", () => {
  it("names what its cross removes", () => {
    const press = vi.fn();
    const remove = vi.fn();
    render(<Chip label="Budget" onPress={press} onRemove={remove} removeLabel="Remove" />);
    fireEvent.click(screen.getByRole("button", { name: "Remove · Budget" }));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(press).not.toHaveBeenCalled();
  });
});

describe("Notice, State, Status, Bar", () => {
  it("reads a refusal at once and the rest in its turn", () => {
    const close = vi.fn();
    render(<><Notice tone="danger" title="Not opened" onClose={close} closeLabel="Close" /><Notice tone="info">Ready</Notice></>);
    expect(screen.getByRole("alert").textContent).toContain("Not opened");
    expect(screen.getByRole("status").textContent).toContain("Ready");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("says whether a place waits or failed", () => {
    const { rerender, container } = render(<State kind="wait" title="Searching" />);
    expect(screen.getByRole("status").textContent).toBe("Searching");
    expect(container.querySelector("section")!.getAttribute("aria-busy")).toBe("true");
    rerender(<State kind="failed" title="Lost" acts={<button>Again</button>} />);
    expect(screen.getByRole("alert").textContent).toBe("Lost");
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.getByRole("button", { name: "Again" })).toBeTruthy();
  });

  it("gives a state its word and a bar its name", () => {
    render(<><Bar label="Main" title="Cocoon" /><Status tone="success" label="Connected" /></>);
    expect(screen.getByLabelText("Main").textContent).toBe("Cocoon");
    expect(screen.getByText("Connected")).toBeTruthy();
  });
});

describe("Progress and Steps", () => {
  it("tells a real measure, rounded down, and none when there is none", () => {
    const { rerender, container } = render(<Progress label="Download" value={0.999} />);
    const bar = screen.getByRole("progressbar", { name: "Download" });
    expect(bar.getAttribute("aria-valuenow")).toBe("99");
    expect(container.querySelectorAll("[data-on]")).toHaveLength(23);
    rerender(<Progress label="Download" value={null} />);
    expect(bar.hasAttribute("aria-valuenow")).toBe(false);
    rerender(<Progress label="Download" value={3} />);
    expect(bar.getAttribute("aria-valuenow")).toBe("100");
  });

  const items = [
    { id: "a", label: "Read", status: "done" as const },
    { id: "b", label: "Write", status: "running" as const },
    { id: "c", label: "Check", status: "waiting" as const },
  ];

  it("shows every step, and tells the one that runs", () => {
    render(<Steps label="Work" items={items} />);
    expect(within(screen.getByRole("list", { name: "Work" })).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("status").textContent).toContain("Write");
  });

  it("says each state in words, and shows what failed", () => {
    render(<Steps label="Work" items={[items[0]!, { id: "x", label: "Send", status: "failed" }]} />);
    expect(screen.getByRole("status").textContent).toMatch(/Failed|Échec/);
  });
});

describe("Skeleton and SaveMark", () => {
  it("shows nothing before 200 ms", () => {
    vi.useFakeTimers();
    render(<Skeleton label="Loading" shape="row" />);
    expect(screen.getByRole("status").textContent).toBe("");
    act(() => void vi.advanceTimersByTime(250));
    expect(screen.getByRole("status").textContent).toBe("Loading");
  });

  it("keeps the button that tries again until the answer", () => {
    const retry = vi.fn();
    const { rerender } = render(<SaveMark state="failed" label="Not saved" onRetry={retry} />);
    const button = screen.getByRole("button", { name: "Not saved" });
    fireEvent.click(button);
    rerender(<SaveMark state="saving" label="Saving" onRetry={retry} />);
    expect(screen.getByRole("button", { name: "Saving" })).toBe(button);
    fireEvent.click(button);
    expect(retry).toHaveBeenCalledTimes(1);
    rerender(<SaveMark state="saved" label="Saved" onRetry={retry} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("img", { name: "Saved" })).toBeTruthy();
  });
});
