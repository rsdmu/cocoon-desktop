import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog, Menu, Panel, Popover, Toasts, ToolRail, leaveToasts, toast, type MenuItem } from "./index.js";
import { placeBeside } from "./behaviour/anchor.js";
import { letterTo, stepBy } from "./behaviour/roving.js";
import { focusPressed } from "./behaviour/stops.js";
import { fitTools } from "./ToolRail.js";

let narrow = false;
beforeEach(() => {
  narrow = false;
  window.matchMedia = ((query: string) => ({
    matches: narrow && query.includes("760"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

const key = (name: string, more = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key: name, ...more });
const settle = () => act(async () => { await Promise.resolve(); });

function Asking({ onClose, unsaved = false }: { onClose?: () => void; unsaved?: boolean }) {
  const [open, setOpen] = useState(false);
  const close = () => { setOpen(false); onClose?.(); };
  return (
    <main>
      <button onClick={() => setOpen(true)}>Open</button>
      <Dialog
        open={open} onClose={close} title="Rename" acts={<button onClick={close}>Done</button>}
        unsaved={unsaved ? { question: "Lose it?", leave: "Leave", stay: "Stay" } : null}
      >
        <input aria-label="Name" />
        <Menu label="Folders" items={[{ id: "a", label: "Alpha", onPress: () => undefined }]} trigger={({ ref, onPress }) => <button ref={ref} onClick={onPress}>Folder</button>} />
      </Dialog>
    </main>
  );
}
const open = (name = "Open") => {
  const button = screen.getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  return button;
};

describe("Dialog", () => {
  it("takes the focus, holds the page, and gives both back", async () => {
    const { container } = render(<Asking />);
    const button = open();
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    expect(container.hasAttribute("inert")).toBe(true);
    key("Escape");
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(container.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it("goes round with Tab", () => {
    render(<Asking />);
    open();
    const close = screen.getByRole("button", { name: "Close" });
    const done = screen.getByRole("button", { name: "Done" });
    done.focus();
    key("Tab");
    expect(document.activeElement).toBe(close);
    key("Tab", { shiftKey: true });
    expect(document.activeElement).toBe(done);
  });

  it("closes the menu on top first, and the menu lives in the dialog", async () => {
    render(<Asking />);
    open();
    const folder = open("Folder");
    const item = screen.getByRole("menuitem", { name: "Alpha" });
    expect(screen.getByRole("dialog").contains(item)).toBe(true);
    key("Escape");
    await settle();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("dialog")).not.toBeNull();
    expect(document.activeElement).toBe(folder);
  });

  it("leaves by the shade, not by a press that began inside", () => {
    const onClose = vi.fn();
    render(<Asking onClose={onClose} />);
    open();
    const shade = screen.getByRole("dialog");
    fireEvent.pointerDown(screen.getByLabelText("Name"));
    fireEvent.click(shade);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(shade);
    fireEvent.click(shade);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("asks inside itself when something is not saved", async () => {
    const onClose = vi.fn();
    render(<Asking unsaved onClose={onClose} />);
    open();
    key("Escape");
    expect(screen.getByText("Lose it?")).toBeTruthy();
    expect(document.activeElement?.textContent).toContain("Stay");
    key("Escape");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Name")));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Leave" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("gives the focus to a neighbour when what opened it is gone", async () => {
    function List() {
      const [rows, setRows] = useState(["a", "b", "c"]);
      const [gone, setGone] = useState<string | null>(null);
      return (
        <div>
          <div>{rows.map((row) => <button key={row} onClick={() => setGone(row)}>{row}</button>)}</div>
          <Dialog open={gone !== null} onClose={() => setGone(null)} title="Delete" acts={<button onClick={() => { setRows(rows.filter((row) => row !== gone)); setGone(null); }}>Yes</button>}>x</Dialog>
        </div>
      );
    }
    render(<List />);
    open("b");
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    await settle();
    expect(document.activeElement?.textContent).toBe("c");
  });
});

describe("Menu", () => {
  const go = vi.fn();
  const items: MenuItem[] = [
    { id: "a", label: "Archive", onPress: go },
    { id: "l", kind: "line" },
    { id: "g", label: "Grid", checked: true, onPress: go },
    { id: "e", label: "Éditer", why: "Not now", onPress: go },
  ];
  const draw = () => render(<><Menu label="Acts" items={items} trigger={({ ref, onPress, expanded }) => <button ref={ref} aria-expanded={expanded} onClick={onPress}>Acts</button>} /><button>After</button></>);

  it("opens on the checked item, moves by keys and letters, and says why", () => {
    draw();
    const trigger = open("Acts");
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(document.activeElement).toBe(screen.getByRole("menuitemcheckbox", { name: "Grid" }));
    key("Home");
    expect(document.activeElement?.textContent).toContain("Archive");
    key("e");
    const closed = screen.getByRole("menuitem", { name: "Éditer" });
    expect(document.activeElement).toBe(closed);
    fireEvent.click(closed);
    expect(go).not.toHaveBeenCalled();
    expect(screen.getByText("Not now")).toBeTruthy();
  });

  it("closes and gives the focus back before the act", async () => {
    draw();
    const trigger = open("Acts");
    fireEvent.click(screen.getByRole("menuitem", { name: "Archive" }));
    await settle();
    expect(go).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes on a press outside, and holds the page on a phone", () => {
    draw();
    open("Acts");
    fireEvent.pointerDown(screen.getByText("After"));
    expect(screen.queryByRole("menu")).toBeNull();
    cleanup();
    narrow = true;
    const { container } = draw();
    open("Acts");
    expect(container.hasAttribute("inert")).toBe(true);
  });
});

describe("Panel and Popover", () => {
  it("stands beside the work, which stays in reach and hears Escape first", async () => {
    const onClose = vi.fn();
    const { container, rerender } = render(<Panel open onClose={onClose} title="Checks" count={2}><button>In</button></Panel>);
    expect(screen.getByRole("complementary", { name: /Checks/ })).toBeTruthy();
    expect(container.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(document.body);
    const mine = (event: Event) => event.preventDefault();
    window.addEventListener("keydown", mine);
    key("Escape");
    await new Promise((resolve) => setTimeout(resolve, 5));
    window.removeEventListener("keydown", mine);
    expect(onClose).not.toHaveBeenCalled();
    key("Escape");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    rerender(<Panel open mode="over" onClose={onClose} title="Checks"><button>In</button></Panel>);
    expect(screen.getByRole("dialog", { name: "Checks" })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("In");
  });

  it("leaves the focus in the field when it is passive", () => {
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    const onClose = vi.fn();
    render(<Popover open passive onClose={onClose} anchor={field} label="Files"><button>One</button></Popover>);
    expect(document.activeElement).toBe(field);
    fireEvent.pointerDown(field);
    expect(onClose).not.toHaveBeenCalled();
    key("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
    field.remove();
  });
});

describe("Toasts", () => {
  afterEach(() => vi.useRealTimers());

  it("goes after 6 s, waits under the pointer, and keeps what must be read", () => {
    vi.useFakeTimers();
    render(<><button>Work</button><Toasts /></>);
    act(() => {
      toast({ text: "Saved", tone: "success" });
      toast({ text: "Refused", tone: "danger" });
    });
    expect(screen.getByRole("status").textContent).toContain("Saved");
    expect(screen.getByRole("alert").textContent).toContain("Refused");
    act(() => screen.getAllByRole("button", { name: "Close" })[0]!.focus());
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.queryByText("Saved")).not.toBeNull();
    act(() => screen.getByRole("button", { name: "Work" }).focus());
    act(() => vi.advanceTimersByTime(6500));
    expect(screen.queryByText("Saved")).toBeNull();
    expect(screen.queryByText("Refused")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Refused")).toBeNull();
  });

  it("leaves an error on its page, and takes along what can be undone or was just told", () => {
    vi.useFakeTimers();
    render(<Toasts />);
    act(() => {
      toast({ text: "Unreadable file", tone: "danger" });
      toast({ text: "Deleted", act: { label: "Undo", onPress: () => undefined } });
    });
    act(() => vi.advanceTimersByTime(2000));
    act(() => { toast({ text: "Not found", tone: "danger" }); leaveToasts(); });
    expect(screen.queryByText("Unreadable file")).toBeNull();
    expect(screen.queryByText("Deleted")).not.toBeNull();
    expect(screen.queryByText("Not found")).not.toBeNull();
    act(() => vi.advanceTimersByTime(6500));
    expect(screen.queryByText("Not found")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  });

  describe("in a narrow window, when something opens over the page", () => {
    /** Told, `wait` ms go by, a dialog opens. Is it still there? */
    const kept = (input: Parameters<typeof toast>[0], wait = 2000, meanwhile = () => undefined as void): boolean => {
      vi.useFakeTimers();
      narrow = true;
      const page = (open: boolean) => <><Toasts /><Dialog open={open} onClose={() => undefined} title="Rename">Name</Dialog></>;
      const { rerender } = render(page(false));
      act(() => { toast(input); meanwhile(); });
      act(() => vi.advanceTimersByTime(wait));
      rerender(page(true));
      const still = screen.queryByText(input.text) !== null;
      act(() => vi.advanceTimersByTime(8000));
      const close = screen.queryAllByRole("button", { name: "Close" }).find((one) => one.closest(".ct-toast"));
      if (close) fireEvent.click(close);
      return still;
    };
    const undo = { label: "Undo", onPress: () => undefined };

    it("good news makes way, unless it was just told or asks to stay", () => {
      expect(kept({ text: "Restart Cocoon", tone: "success", stay: true })).toBe(true);
      cleanup();
      expect(kept({ text: "Exported", tone: "success" })).toBe(false);
      cleanup();
      expect(kept({ text: "Closed" }, 500)).toBe(true);
    });
    it("an undo stays, even one whose time is counted", () => {
      expect(kept({ text: "Deleted", act: undo })).toBe(true);
      cleanup();
      expect(kept({ text: "Slide deleted", stay: false, act: undo })).toBe(true);
    });
    it("an error stays, even one that came along from the page before", () => {
      expect(kept({ text: "Not found", tone: "danger" }, 2000, leaveToasts)).toBe(true);
    });
    it("a warning stays", () => {
      expect(kept({ text: "Image too large", tone: "warning" })).toBe(true);
    });
  });

  it("says the same words once, and folds more than three", () => {
    render(<Toasts />);
    const onPress = vi.fn();
    act(() => {
      toast({ text: "One", stay: true });
      toast({ text: "One", stay: true });
      for (const text of ["Two", "Three", "Four"]) toast({ text, act: { label: `Undo ${text}`, onPress } });
    });
    expect(screen.queryByText("One")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "1 more" }));
    expect(screen.getAllByText("One")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Undo Four" }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Four")).toBeNull();
  });
});

describe("ToolRail", () => {
  it("is one stop of Tab, moved by its arrows", async () => {
    render(<ToolRail vertical label="Tools" items={(["bold", "italic"] as const).map((icon) => ({ id: icon, icon, label: icon, onPress: () => undefined }))} />);
    expect(screen.getByRole("toolbar", { name: "Tools" }).getAttribute("aria-orientation")).toBe("vertical");
    const [bold, italic] = [screen.getByRole("button", { name: "bold" }), screen.getByRole("button", { name: "italic" })];
    await waitFor(() => expect([bold.tabIndex, italic.tabIndex]).toEqual([0, -1]));
    act(() => bold.focus());
    key("ArrowDown");
    expect(document.activeElement).toBe(italic);
  });

  it("keeps room for « More »", () => {
    const lines = [false, false, true, false];
    expect(fitTools(200, 32, lines, 0)).toBe(4);
    expect(fitTools(120, 32, lines, 0)).toBe(2);
    expect(fitTools(20, 32, lines, 0)).toBe(0);
  });
});

describe("where things go", () => {
  const view = { left: 0, top: 0, right: 400, bottom: 300 };
  const size = { width: 200, height: 100 };
  it("turns over, slides in, and stays above the keyboard", () => {
    const low = { left: 300, top: 250, right: 340, bottom: 280 };
    expect(placeBeside({ anchor: low, size, view, margin: 8 })).toMatchObject({ side: "top", left: 192, top: 150 });
    const high = { left: 10, top: 20, right: 50, bottom: 50 };
    expect(placeBeside({ anchor: high, size, view: { ...view, bottom: 120 }, margin: 8 })).toMatchObject({ side: "bottom", top: 50, maxHeight: 62 });
  });
  it("steps and finds letters", () => {
    expect(stepBy("ArrowUp", 0, 3)).toBe(2);
    expect(stepBy("ArrowRight", 0, 3, { axis: "vertical" })).toBeNull();
    const letters = { typed: "", at: -Infinity };
    expect(letterTo("e", 0, ["Ab", "Écrire", "Envoyer"], letters, 1)).toBe(1);
    expect(letterTo("n", 1, ["Ab", "Écrire", "Envoyer"], letters, 2)).toBe(2);
  });
});

describe("Safari", () => {
  it("gives the focus to a button that is pressed, but not to one that keeps it elsewhere", () => {
    document.addEventListener("mousedown", focusPressed);
    render(<><button type="button">One</button><div onMouseDown={(event) => event.preventDefault()}><button type="button">Two</button></div></>);
    fireEvent.mouseDown(screen.getByText("One"));
    expect(document.activeElement).toBe(screen.getByText("One"));
    fireEvent.mouseDown(screen.getByText("Two"));
    expect(document.activeElement).toBe(screen.getByText("One"));
    document.removeEventListener("mousedown", focusPressed);
  });
});
