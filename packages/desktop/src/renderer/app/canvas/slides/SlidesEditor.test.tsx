import { act, cleanup, fireEvent, render, screen, waitFor, within, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasDoc, ChangeSet, DocOp, Slide } from "@cocoon/shared";
import { tell } from "../../areas.js";
import { useChosen } from "../chosen.js";

const store = vi.hoisted(() => ({ edit: vi.fn(), settle: vi.fn(), setSelection: vi.fn() }));
vi.mock("../../../client/store.js", () => ({ actions: { edit: store.edit, settle: store.settle }, setSelection: store.setSelection, useLocale: () => "en", useSettings: () => ({ locale: "en" }) }));
vi.setConfig({ testTimeout: 30_000 });
const { SlidesEditor } = await import("./SlidesEditor.js");

const slide = (id: string, more: Partial<Slide> = {}): Slide => ({ id, layout: "content", title: `Title ${id}`, bullets: ["first", "second"], notes: "", author: "source", ...more });
const docOf = (slides: Slide[]): CanvasDoc => ({
  id: "d", title: "Deck", origin: "draft", sourcePath: null, savedPath: null, revision: 1, savedRevision: 0, content: { kind: "slides", slides },
  warnings: [], createdAt: "", updatedAt: "", canUndo: false, canRedo: false,
});
const setOf = (...ops: DocOp[]): ChangeSet => ({ id: "set", docId: "d", sessionId: "s", messageId: "m", baseRevision: 1, summary: "", createdAt: "", changes: ops.map((op, i) => ({ id: `c${i}`, op, before: "", after: "", reason: "Clearer", status: "pending" as const })) });

/** Applies the few ops these tests make, as the store would. */
function Held({ first, sets = [], readOnly = false }: { first: Slide[]; sets?: ChangeSet[]; readOnly?: boolean }) {
  const [slides, setSlides] = useState(first);
  store.edit.mockImplementation((_: string, ops: DocOp[]) => {
    setSlides((now) => ops.reduce((list, op) => {
      if (op.op === "replace_slide") return list.map((s) => (s.id === op.slideId ? op.slide : s));
      if (op.op === "delete_slide") return list.filter((s) => s.id !== op.slideId);
      const put = (rest: Slide[], after: string | null, one: Slide) => { const at = after === null ? 0 : rest.findIndex((s) => s.id === after) + 1; return [...rest.slice(0, at), one, ...rest.slice(at)]; };
      if (op.op === "insert_slide") return put(list, op.afterId, op.slide);
      if (op.op === "move_slide") return put(list.filter((s) => s.id !== op.slideId), op.afterId, list.find((s) => s.id === op.slideId)!);
      return list;
    }, now));
    return Promise.resolve();
  });
  return <SlidesEditor doc={docOf(slides)} sessionId="s" changeSets={sets} readOnly={readOnly} />;
}
const thumbs = () => within(screen.getByRole("navigation", { name: "Slides" })).getAllByRole("button", { name: /^(Slide \d|New slide)/ });
const lastOps = (): DocOp[] => store.edit.mock.calls.at(-1)![1];

beforeEach(() => { store.edit.mockReset(); store.settle.mockReset().mockResolvedValue({}); });
afterEach(cleanup);

describe("SlidesEditor", () => {
  it("writes the title in place and cuts a point with Enter, joins it with Backspace", async () => {
    render(<Held first={[slide("1")]} />);
    const title = screen.getByRole("textbox", { name: "Slide title" });
    title.textContent = "New";
    fireEvent.input(title);
    expect(lastOps()).toMatchObject([{ op: "replace_slide", slide: { title: "New", author: "user" } }]);
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Point 2" }), { key: "Enter" });
    expect(lastOps()).toMatchObject([{ slide: { bullets: ["first", "second", ""] } }]);
    // At once, so that the next letter is not lost.
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Point 3" }));
    fireEvent.keyDown(document.activeElement!, { key: "Backspace" });
    expect(lastOps()).toMatchObject([{ slide: { bullets: ["first", "second"] } }]);
  });

  it("shows the points of a table or a chart, and only when there are some", () => {
    const table = { headers: ["Who"], rows: [["Ann"]] };
    const chart = { type: "bar" as const, labels: ["May"], series: [{ name: "Paid", values: [2] }] };
    const { unmount } = render(<Held first={[slide("1", { layout: "table", table, bullets: ["Paid late"] })]} />);
    const point = screen.getByRole("textbox", { name: "Point 1" });
    // Emptied while one writes, it stays to be written in.
    point.textContent = "";
    fireEvent.input(point);
    expect(lastOps()).toMatchObject([{ slide: { layout: "table", bullets: [""], table } }]);
    expect(screen.getByRole("textbox", { name: "Point 1" })).toBeTruthy();
    unmount();
    render(<Held first={[slide("1", { layout: "chart", chart, bullets: ["Paid late"] }), slide("2", { layout: "chart", chart, bullets: [""] })]} />);
    expect(screen.getByRole("textbox", { name: "Point 1" }).textContent).toBe("Paid late");
    fireEvent.click(thumbs()[1]);
    expect(screen.queryByRole("textbox", { name: "Point 1" })).toBeNull();
  });

  it("moves with Alt and an arrow, chooses with an arrow, and says it", () => {
    render(<Held first={[slide("1"), slide("2"), slide("3")]} />);
    fireEvent.keyDown(thumbs()[0], { key: "ArrowDown", altKey: true });
    expect(lastOps()).toEqual([{ op: "move_slide", slideId: "1", afterId: "2" }]);
    expect(screen.getByText("Slide moved: 2 of 3.")).toBeTruthy();
    fireEvent.keyDown(thumbs()[1], { key: "ArrowDown" });
    expect(thumbs()[2].getAttribute("aria-current")).toBe("true");
  });

  it("gives the next key to the slide just chosen, in the same frame", () => {
    render(<Held first={[slide("1"), slide("2"), slide("3")]} />);
    thumbs()[0].focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown", altKey: true });
    expect(lastOps()).toEqual([{ op: "move_slide", slideId: "2", afterId: "3" }]);
  });

  it("deletes from the strip and shows the next slide", () => {
    render(<Held first={[slide("1"), slide("2")]} />);
    fireEvent.keyDown(thumbs()[0], { key: "Delete" });
    expect(lastOps()).toEqual([{ op: "delete_slide", slideId: "1" }]);
    expect(thumbs()).toHaveLength(1);
    expect(thumbs()[0].getAttribute("aria-current")).toBe("true");
  });

  it("shows a proposal before and after, and chooses the one of the slide that is shown", () => {
    const next = slide("1", { title: "Better" });
    render(<Held first={[slide("1"), slide("2")]} sets={[setOf({ op: "replace_slide", slideId: "1", slide: next }, { op: "delete_slide", slideId: "2" })]} />);
    const box = screen.getByRole("region", { name: "Change" });
    expect(within(box).getByText("Clearer")).toBeTruthy();
    const stage = document.querySelector(".cv-stage-slide")!;
    expect(stage.textContent).toContain("Better");
    expect(stage.querySelectorAll(".cv-changed")).toHaveLength(1);
    fireEvent.click(within(box).getByText("Now"));
    expect(document.querySelector(".cv-stage-slide")!.textContent).toContain("Title 1");
    const { result } = renderHook(() => useChosen());
    expect(result.current).toBe("c0");
    act(() => tell("reveal", { docId: "d", slideId: "2" }));
    expect(result.current).toBe("c1");
    expect(thumbs()[1].getAttribute("aria-label")).toContain("Delete");
  });

  it("shows proposed notes under the slide, struck and lit, alone or with the slide", () => {
    const table = { headers: ["Who"], rows: [["Ann"]] };
    const now = slide("1", { layout: "table", table, notes: "Thank the team." });
    const told = () => {
      const notes = screen.getByRole("group", { name: "Notes changed" });
      return [notes.querySelector("del")?.textContent, notes.querySelector("ins")?.textContent];
    };
    const { unmount } = render(<Held first={[now]} sets={[setOf({ op: "replace_slide", slideId: "1", slide: { ...now, notes: "Thank the volunteers.", author: "cocoon" } })]} />);
    expect(told()).toEqual(["team", "volunteers"]);
    // The slide itself does not change: nothing to compare, and it is said.
    const box = screen.getByRole("region", { name: "Change" });
    expect(within(box).getByText("Notes changed")).toBeTruthy();
    expect(within(box).queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Speaker notes" })).toBeNull();
    unmount();
    render(<Held first={[now]} sets={[setOf({ op: "replace_slide", slideId: "1", slide: { ...now, table: { headers: ["Who"], rows: [["Bob"]] }, notes: "" } })]} />);
    expect(told()).toEqual(["Thank the team.", undefined]);
    expect(screen.getByText("Slide changed")).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });

  it("goes to the slide it is asked to reveal", () => {
    render(<Held first={[slide("1"), slide("2")]} />);
    act(() => tell("reveal", { docId: "d", slideId: "2" }));
    expect(thumbs()[1].getAttribute("aria-current")).toBe("true");
    expect(store.setSelection).toHaveBeenLastCalledWith(expect.objectContaining({ slideId: "2" }));
  });

  it("presents without the notes: arrows, then Escape", () => {
    render(<Held first={[slide("1", { notes: "secret" }), slide("2")]} />);
    fireEvent.click(screen.getByRole("button", { name: "Present" }));
    const show = screen.getByRole("dialog", { name: "Presentation" });
    expect(show.textContent).not.toContain("secret");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(show.textContent).toContain("Title 2");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(thumbs()[1].getAttribute("aria-current")).toBe("true");
  });

  it("edits the figures of a chart, and refuses what is not a number", () => {
    render(<Held first={[slide("1", { layout: "chart", chart: { type: "bar", labels: ["A"], series: [{ name: "Sales", values: [1] }] } })]} />);
    fireEvent.click(screen.getByRole("button", { name: "Figures" }));
    const cell = screen.getByRole("textbox", { name: "Sales, A" });
    fireEvent.change(cell, { target: { value: "12,5" } });
    expect(lastOps()).toMatchObject([{ slide: { chart: { series: [{ values: [12.5] }] } } }]);
    const calls = store.edit.mock.calls.length;
    fireEvent.change(cell, { target: { value: "abc" } });
    expect(store.edit.mock.calls.length).toBe(calls);
    expect(cell.getAttribute("aria-invalid")).toBe("true");
  });

  it("only shows when the person may not write", () => {
    render(<Held first={[slide("1")]} readOnly />);
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Add a slide" })).toBeNull();
    expect(screen.getByRole("button", { name: "Present" })).toBeTruthy();
  });
});
