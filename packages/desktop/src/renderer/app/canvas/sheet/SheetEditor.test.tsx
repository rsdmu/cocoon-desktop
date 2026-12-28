import { act, cleanup, render, screen, waitFor, within, renderHook } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CanvasDoc, ChangeSet, Cell } from "@cocoon/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { actions, client, useDoc, useSelection } from "../../../client/store.js";
import { startMock } from "../../../client/mock/start.js";
import { hear, tell } from "../../areas.js";
import { useChosen } from "../chosen.js";
import { Chart } from "./Chart.js";
import { SheetEditor } from "./SheetEditor.js";

// A page of cells is long to read by role when the machine is busy.
vi.setConfig({ testTimeout: 30_000 });

const v = (value: Cell["value"]): Cell => ({ value });
let doc: CanvasDoc;

function Held({ sets = [], readOnly = false }: { sets?: ChangeSet[]; readOnly?: boolean }) {
  const now = useDoc(doc.id);
  return now && <SheetEditor doc={now} sessionId="s" changeSets={sets} readOnly={readOnly} />;
}
const cell = (name: string) => document.querySelector<HTMLElement>(`[role=gridcell][id$='-${name}']`)!;
const field = () => screen.getByRole<HTMLInputElement>("combobox", { name: /^Content of/ });

beforeEach(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  const mock = await startMock({ locale: "en", theme: "light", pace: 0 });
  const [session] = await mock.sessions();
  const made = await client().openDoc(session.id, { kind: "sheet", title: "Test" });
  const old = made.content.kind === "sheet" ? made.content.sheets : [];
  doc = await actions.edit(made.id, [
    { op: "add_sheet", sheet: { id: "one", name: "One", charts: [], rows: [[v("Name"), v("Price")], [v("Ink"), v(4)], [v("Pen"), v(6)]] } },
    { op: "add_sheet", sheet: { id: "two", name: "Two", charts: [], rows: [] } },
    ...old.map((s) => ({ op: "delete_sheet" as const, sheetId: s.id })),
  ]);
});
afterEach(cleanup);

describe("SheetEditor", () => {
  it("is a grid that tells its size and its active cell", async () => {
    render(<Held />);
    const grid = screen.getByRole("grid", { name: "One" });
    expect(Number(grid.getAttribute("aria-rowcount"))).toBeGreaterThan(100);
    grid.focus();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    expect(grid.getAttribute("aria-activedescendant")).toBe(cell("B2").id);
    expect(field().value).toBe("4");
  });

  it("types, calculates and moves on; Escape keeps the old value", async () => {
    render(<Held />);
    screen.getByRole("grid").focus();
    await userEvent.keyboard("{Control>}{End}{/Control}{ArrowDown}=SUM(B2:B3){Enter}");
    await waitFor(() => expect(cell("B4").textContent).toBe("10"));
    expect(screen.getByRole("grid").getAttribute("aria-activedescendant")).toBe(cell("B5").id);
    await userEvent.keyboard("{ArrowUp}{F2}");
    expect(document.activeElement?.className).toBe("csh-editor");
    await userEvent.keyboard("9{Escape}");
    expect(cell("B4").textContent).toBe("10");
    expect(document.activeElement).toBe(screen.getByRole("grid"));
  });

  it("fills down, clears, and adds up what is selected", async () => {
    render(<Held />);
    screen.getByRole("grid").focus();
    await userEvent.keyboard("{ArrowRight}{ArrowDown}{Shift>}{ArrowDown}{/Shift}");
    expect(screen.getByText("Average").nextSibling?.textContent).toBe("5");
    await userEvent.keyboard("{Control>}d{/Control}");
    await waitFor(() => expect(cell("B3").textContent).toBe("4"));
    await userEvent.keyboard("{Delete}");
    await waitFor(() => expect(cell("B2").textContent).toBe(""));
  });

  it("opens the file a value was read in, until another value takes its place", async () => {
    const from = { sourcePath: "/a/Roof.pdf", fileName: "Roof.pdf", location: "page 1", excerpt: "$4.00" };
    await actions.edit(doc.id, [{ op: "set_cells", sheetId: "one", cells: [{ row: 1, col: 1, cell: { value: 4, from } }] }]);
    render(<Held />);
    const way = () => screen.queryByRole("button", { name: "Read in Roof.pdf, page 1" });
    expect(way()).toBeNull();
    screen.getByRole("grid").focus();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    const heard = vi.fn();
    const stop = hear("citation", heard);
    await userEvent.click(way()!);
    stop();
    expect(heard).toHaveBeenCalledWith({ sessionId: "s", citation: from });
    screen.getByRole("grid").focus();
    await userEvent.keyboard("5{Enter}{ArrowUp}");
    await waitFor(() => expect(cell("B2").textContent).toContain("5"));
    expect(way()).toBeNull();
  });

  it("writes nothing when it is read only", async () => {
    const edit = vi.spyOn(actions, "edit");
    render(<Held readOnly />);
    screen.getByRole("grid").focus();
    await userEvent.keyboard("5{Enter}{Delete}{F2}");
    expect(edit).not.toHaveBeenCalled();
    expect(screen.queryByRole("toolbar")).toBeNull();
  });

  it("shows a proposal where it stands, and chooses it when one comes to it", async () => {
    const op = { op: "set_cells" as const, sheetId: "one", cells: [{ row: 1, col: 1, cell: v(5) }] };
    const set: ChangeSet = { id: "set", docId: doc.id, sessionId: "s", messageId: "m", baseRevision: 1, summary: "", createdAt: "", changes: [{ id: "c", op, before: "4", after: "5", reason: "New price", status: "pending" }] };
    render(<Held sets={[set]} />);
    expect(cell("B2").getAttribute("aria-label")).toBe("B2: 5 instead of 4");
    screen.getByRole("grid").focus();
    await userEvent.keyboard("{ArrowDown}{ArrowRight}");
    expect(screen.getByRole("note", { name: "Change" }).textContent).toBe("New price");
    expect(renderHook(() => useChosen()).result.current).toBe("c");
  });

  it("says a colour in a word, and shows the word of a proposed one", () => {
    const paint = (row: number, col: number, now: Cell) => ({ row, col, cell: now });
    const op = { op: "set_cells" as const, sheetId: "one", cells: [paint(1, 1, { value: 4, fill: "red" }), paint(2, 1, { value: null, fill: "green" }), paint(6, 6, { value: null, fill: "yellow" })] };
    const set: ChangeSet = { id: "set", docId: doc.id, sessionId: "s", messageId: "m", baseRevision: 1, summary: "", createdAt: "", changes: [{ id: "c", op, before: "", after: "", reason: "", status: "pending" }] };
    render(<Held sets={[set]} />);
    expect(cell("B2").getAttribute("aria-label")).toBe("B2: 4, red instead of 4");
    expect(cell("B2").textContent).toBe("4red");
    expect(cell("B2").dataset.fill).toBe("red");
    // A value that goes leaves a dash: the word of the colour does not take its place.
    expect(cell("B3").textContent).toBe("6—green");
    // An empty cell can have a colour: it shows its word, not a dash.
    expect(cell("G7").textContent).toBe("yellow");
    expect(cell("G7").getAttribute("aria-label")).toBe("G7: yellow instead of nothing");
  });

  it("goes to a place asked from the conversation, on its own sheet", async () => {
    render(<Held />);
    tell("reveal", { docId: doc.id, range: { sheetId: "two", a1: "C3:D4" } });
    await waitFor(() => expect(screen.getByRole("grid", { name: "Two" })).toBeTruthy());
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Cell" }).value).toBe("C3");
  });

  it("gives the next request the cells the person chose, never those Cocoon shows", async () => {
    render(<Held />);
    const told = renderHook(() => useSelection()).result;
    screen.getByRole("grid").focus();
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(told.current?.range?.a1).toBe("A2"));
    act(() => tell("reveal", { docId: doc.id, range: { sheetId: "one", a1: "B3" } }));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Cell" }).value).toBe("B3");
    // Longer than a choice takes to be told.
    await act(() => new Promise((done) => setTimeout(done, 250)));
    expect(told.current).toBeNull();
    await userEvent.keyboard("{ArrowUp}");
    await waitFor(() => expect(told.current?.range?.a1).toBe("B2"));
  });
});

it("reads a chart value by value, and as a table", async () => {
  render(<Chart type="bar" title="Costs" labels={["Jan", "Feb"]} series={[{ name: "Rent", values: [1, 2] }, { name: "Pay", values: [3, 4] }]} />);
  screen.getByRole("group", { name: /^Costs/ }).focus();
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  expect(document.querySelector("[aria-live]")?.textContent).toContain("Feb");
  expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
});
