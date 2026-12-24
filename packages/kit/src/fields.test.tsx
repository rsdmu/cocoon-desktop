import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Choice } from "./Choice.js";
import { Field } from "./Field.js";
import { FileDrop } from "./FileDrop.js";
import { isAccepted, namedTypes } from "./fileRules.js";
import { Search } from "./Search.js";
import { Segment } from "./Segment.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const told = (node: HTMLElement) =>
  (node.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean).map((id) => document.getElementById(id)?.textContent);

describe("Field", () => {
  it("ties its label, its hint and what is wrong", () => {
    const { rerender } = render(<Field label="Email" value="a" onChange={() => {}} hint="Work address" />);
    const input = screen.getByLabelText("Email");
    expect(told(input)).toEqual(["Work address"]);
    expect(input.getAttribute("aria-invalid")).toBeNull();
    rerender(<Field label="Email" value="a" onChange={() => {}} hint="Work address" wrong="Not complete" />);
    expect(told(input)).toEqual(["Not complete", "Work address"]);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Not complete");
  });

  it("gives its words, and Enter", () => {
    const change = vi.fn();
    const enter = vi.fn();
    render(<Field label="Name" value="" onChange={change} onEnter={enter} />);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Ada" } });
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Enter" });
    expect(change).toHaveBeenCalledWith("Ada");
    expect(enter).toHaveBeenCalledTimes(1);
  });

  it("breaks a line with Enter in an area, and acts with Ctrl+Enter", () => {
    const enter = vi.fn();
    render(<Field as="area" label="Note" value="" onChange={() => {}} onEnter={enter} />);
    fireEvent.keyDown(screen.getByLabelText("Note"), { key: "Enter" });
    expect(enter).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByLabelText("Note"), { key: "Enter", ctrlKey: true });
    expect(enter).toHaveBeenCalledTimes(1);
  });

  it("shows and hides a password", () => {
    render(<Field label="Word" type="password" value="x" onChange={() => {}} />);
    const input = screen.getByLabelText("Word") as HTMLInputElement;
    expect(input.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show the password" }));
    expect(input.type).toBe("text");
    fireEvent.click(screen.getByRole("button", { name: "Hide the password" }));
    expect(input.type).toBe("password");
  });

  it("does not show a first option as chosen when the value is unknown", () => {
    render(<Field as="select" label="Language" value="" onChange={() => {}} options={[{ value: "fr", label: "Français" }]} />);
    expect((screen.getByLabelText("Language") as HTMLSelectElement).value).toBe("");
  });
});

describe("Choice", () => {
  it("is pressed by its words, and is a switch when asked", () => {
    const change = vi.fn();
    render(<Choice as="switch" label="Updates" checked={false} onChange={change} />);
    fireEvent.click(screen.getByText("Updates"));
    expect(change).toHaveBeenCalledWith(true);
    expect(screen.getByRole("switch", { name: "Updates" })).toBeTruthy();
  });

  it("closed, it stays in reach, says why and changes nothing", () => {
    const change = vi.fn();
    render(<Choice label="Send" checked={false} onChange={change} why="No mail" />);
    const box = screen.getByRole("checkbox", { name: "Send" }) as HTMLInputElement;
    fireEvent.click(box);
    expect(change).not.toHaveBeenCalled();
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(false);
    expect(told(box)).toEqual(["No mail"]);
  });
});

describe("Search", () => {
  function Held({ outer }: { outer: () => void }) {
    const [value, setValue] = useState("plan");
    return <div onKeyDown={outer}><Search label="Search" value={value} onChange={setValue} found="3 found" /></div>;
  }

  it("clears by its button and keeps the focus", () => {
    render(<Held outer={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    const box = screen.getByRole("searchbox", { name: "Search" }) as HTMLInputElement;
    expect(box.value).toBe("");
    expect(document.activeElement).toBe(box);
    expect(screen.queryByRole("button", { name: "Clear the search" })).toBeNull();
  });

  it("empties with Escape first, then leaves Escape to its place", () => {
    const outer = vi.fn();
    render(<Held outer={outer} />);
    const box = screen.getByRole("searchbox");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(outer).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(outer).toHaveBeenCalledTimes(1);
  });

  it("says what is found once it has settled", () => {
    vi.useFakeTimers();
    render(<Held outer={() => {}} />);
    expect(screen.getByRole("status").textContent).toBe("");
    act(() => void vi.advanceTimersByTime(800));
    expect(screen.getByRole("status").textContent).toBe("3 found");
  });
});

describe("Segment", () => {
  const items = [{ id: "a", label: "A" }, { id: "b", label: "B", why: "Closed" }, { id: "c", label: "C" }];
  function Held({ as, seen }: { as: "radio" | "tabs"; seen: (id: string) => void }) {
    const [value, setValue] = useState("a");
    return <Segment as={as} idBase="x" label="Parts" items={items} value={value} onChange={(id) => { seen(id); setValue(id); }} />;
  }

  it("moves with the arrows, and a closed part is read but not chosen", () => {
    const seen = vi.fn();
    render(<Held as="radio" seen={seen} />);
    const [a, b, c] = screen.getAllByRole("radio") as [HTMLElement, HTMLElement, HTMLElement];
    a.focus();
    fireEvent.keyDown(a, { key: "ArrowRight" });
    expect(document.activeElement).toBe(b);
    expect(told(b)).toEqual(["Closed"]);
    expect(seen).not.toHaveBeenCalled();
    fireEvent.keyDown(b, { key: "ArrowRight" });
    expect(seen).toHaveBeenCalledWith("c");
    expect(c.getAttribute("aria-checked")).toBe("true");
    expect([a.tabIndex, b.tabIndex, c.tabIndex]).toEqual([-1, -1, 0]);
    fireEvent.keyDown(c, { key: "ArrowRight" });
    expect(document.activeElement).toBe(a);
  });

  it("names its tabs and their panels", () => {
    render(<Held as="tabs" seen={() => {}} />);
    const tab = screen.getByRole("tab", { name: "A" });
    expect([tab.id, tab.getAttribute("aria-controls"), tab.getAttribute("aria-selected")]).toEqual(["x-tab-a", "x-panel-a", "true"]);
  });
});

describe("FileDrop", () => {
  const pdf = new File(["a"], "a.pdf", { type: "application/pdf" });
  const exe = new File(["b"], "b.exe");
  const carry = (files: File[]) => ({ dataTransfer: { types: ["Files"], files, dropEffect: "none" } });

  it("shows the drag, takes what fits and says why the rest does not", () => {
    const files = vi.fn();
    render(<FileDrop multiple label="Drop here" accept=".pdf,.docx" onFiles={files} />);
    const zone = screen.getByRole("group", { name: "Drop here" });
    fireEvent.dragEnter(zone, carry([]));
    expect(zone.className).toContain("is-over");
    fireEvent.drop(zone, carry([pdf, exe]));
    expect(zone.className).not.toContain("is-over");
    expect(files).toHaveBeenCalledWith([pdf]);
    expect(screen.getByRole("status").textContent).toContain("“b.exe” was not added. Accepted: PDF, DOCX.");
  });

  it("takes one file when one is asked, none while busy", () => {
    const files = vi.fn();
    const { rerender } = render(<FileDrop label="Drop here" onFiles={files} />);
    fireEvent.drop(screen.getByRole("group"), carry([pdf, exe]));
    expect(files).toHaveBeenCalledWith([pdf]);
    rerender(<FileDrop busy label="Drop here" onFiles={files} />);
    fireEvent.drop(screen.getByRole("group"), carry([pdf]));
    expect(files).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Adding…")).toBeTruthy();
  });

  it("opens the window's own picker when there is one", () => {
    const pick = vi.fn();
    render(<FileDrop label="Drop here" onFiles={() => {}} onPick={pick} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose a file" }));
    expect(pick).toHaveBeenCalledTimes(1);
  });

  it("reads `accept` as the browser does", () => {
    expect(isAccepted({ name: "X.PDF", type: "" }, ".pdf")).toBe(true);
    expect(isAccepted({ name: "x", type: "image/png" }, "image/*")).toBe(true);
    expect(isAccepted({ name: "x.txt", type: "text/plain" }, "image/*,.pdf")).toBe(false);
    expect(namedTypes("image/*,.pdf")).toBe("");
  });
});
