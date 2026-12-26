import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startMock } from "../../../client/mock/start.js";
import { actions, client, useChanges, useDoc } from "../../../client/store.js";
import { getState } from "../../../client/state.js";
import { hear } from "../../areas.js";
import { choose } from "../chosen.js";
import { TextEditor } from "./TextEditor.js";

const ID = "d_letter";
function Page({ readOnly = false }: { readOnly?: boolean }) {
  const doc = useDoc(ID);
  const sets = useChanges(ID);
  return doc ? <TextEditor doc={doc} sessionId="s_letter" changeSets={sets} readOnly={readOnly} /> : null;
}
const blocks = () => { const { content } = getState().docs[ID]; return content.kind === "text" ? content.blocks : []; };
const wordsOf = (id: string) => document.querySelector<HTMLElement>(`[data-bid="${id}"] [data-text]`)!;
const put = (el: HTMLElement, from: number, to = from) => act(() => {
  el.closest<HTMLElement>(".cv-text")!.focus();
  document.getSelection()!.setBaseAndExtent(el.firstChild!, from, el.firstChild!, to);
  document.dispatchEvent(new Event("selectionchange"));
});
const before = (inputType: string, data: string | null = null) => {
  const event = new InputEvent("beforeinput", { inputType, data, bubbles: true, cancelable: true });
  act(() => { document.querySelector(".cv-text")!.dispatchEvent(event); });
  return event;
};

describe("the text editor", { timeout: 60_000 }, () => {
  beforeEach(async () => {
    await startMock({ locale: "en", theme: "light", pace: 0 });
    await actions.openSession("s_letter");
  });
  afterEach(cleanup);

  it("is a named field with real headings", () => {
    render(<Page />);
    expect(screen.getByRole("textbox", { name: /Letter to members/ }).getAttribute("aria-multiline")).toBe("true");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("reads back what the browser writes, and sends it when the focus leaves", async () => {
    render(<Page />);
    const el = wordsOf("b_hello");
    put(el, 4);
    const event = before("insertText", "r");
    expect(event.defaultPrevented).toBe(false);
    act(() => {
      (el.firstChild as Text).insertData(4, "r");
      document.getSelection()!.collapse(el.firstChild, 5);
      el.dispatchEvent(new InputEvent("input", { inputType: "insertText", bubbles: true }));
    });
    fireEvent.blur(document.querySelector(".cv-text")!);
    await waitFor(() => expect(blocks().find((b) => b.id === "b_hello")).toMatchObject({ runs: [{ text: "Dearr members," }], author: "user" }));
  });

  it("splits on Enter and puts the caret in the new block", () => {
    render(<Page />);
    put(wordsOf("b_hello"), 5);
    expect(before("insertParagraph").defaultPrevented).toBe(true);
    const next = document.querySelector('[data-bid="b_hello"]')!.nextElementSibling!;
    expect(next.textContent).toContain("members,");
    expect(next.contains(document.getSelection()!.anchorNode)).toBe(true);
  });

  it("puts the caret in the words when a line changes its form, and writes itself what would fall beside", () => {
    render(<Page />);
    const line = wordsOf("b_hello");
    put(line, 0);
    before("insertText", "-");
    act(() => {
      (line.firstChild as Text).insertData(0, "-");
      document.getSelection()!.collapse(line.firstChild, 1);
      line.dispatchEvent(new InputEvent("input", { inputType: "insertText", bubbles: true }));
    });
    expect(before("insertText", " ").defaultPrevented).toBe(true);
    const item = wordsOf("b_hello");
    expect(item.tagName).toBe("LI");
    expect(item.contains(document.getSelection()!.anchorNode)).toBe(true);
    // The browser put the caret beside the words all the same.
    act(() => { document.getSelection()!.collapse(document.querySelector('[data-bid="b_hello"]'), 0); document.dispatchEvent(new Event("selectionchange")); });
    expect(before("insertText", "A").defaultPrevented).toBe(true);
    expect(wordsOf("b_hello").textContent).toMatch(/^A/);
  });

  it("takes one pasted line as it is, with the look of the words before it, whatever break ends it", () => {
    render(<Page />);
    const paste = (text: string) => {
      const event = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: { getData: (kind: string) => (kind === "text/plain" ? text : "") } });
      act(() => { document.querySelector(".cv-text")!.dispatchEvent(event); });
    };
    put(wordsOf("b_hello"), 0, 4);
    before("formatBold");
    const bold = document.querySelector('[data-bid="b_hello"] strong')!.firstChild!;
    act(() => { document.getSelection()!.collapse(bold, 4); document.dispatchEvent(new Event("selectionchange")); });
    paste("est\n");
    expect(document.querySelector('[data-bid="b_hello"] strong')!.textContent).toBe("Dearest");
    const many = document.querySelectorAll("[data-bid]").length;
    paste(" - so\r\n");
    expect(document.querySelector('[data-bid="b_hello"] strong')!.textContent).toBe("Dearest - so");
    expect(document.querySelectorAll("[data-bid]")).toHaveLength(many);
  });

  it("keeps the letters and the caret when another revision comes", async () => {
    render(<Page />);
    put(wordsOf("b_hello"), 4);
    const doc = getState().docs[ID];
    await act(async () => { await client().applyOps(ID, doc.revision, [{ op: "delete_block", blockId: "b_date" }]).then(() => client().doc(ID)); });
    expect(document.querySelector('[data-bid="b_date"]')).toBeNull();
    expect(document.getSelection()!.anchorNode).toBe(wordsOf("b_hello").firstChild);
    expect(document.getSelection()!.anchorOffset).toBe(4);
  });

  it("shows the proposals with ins and del, and a press on one chooses it", () => {
    render(<Page />);
    expect(document.querySelectorAll("ins").length).toBeGreaterThan(0);
    expect(document.querySelectorAll("del").length).toBeGreaterThan(0);
    const changes = [...document.querySelectorAll<HTMLElement>(".cv-change")];
    expect(changes.length).toBeGreaterThan(1);
    for (const one of changes.slice(0, 2)) {
      fireEvent.click(one);
      expect(changes.filter((each) => each.hasAttribute("aria-current"))).toEqual([one]);
    }
    // The yes and the no are at the foot of the page, once.
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("gives what is selected to the conversation", async () => {
    render(<Page />);
    const asked = vi.fn();
    const off = hear("compose", asked);
    put(wordsOf("b_hello"), 0, 4);
    fireEvent.click(await screen.findByRole("button", { name: "Ask Cocoon" }, { timeout: 20_000 }));
    expect(asked).toHaveBeenCalledWith({ text: "", focus: true });
    off();
  });

  it("writes in the cells of a table", async () => {
    render(<Page />);
    const cell = screen.getByRole("textbox", { name: "Usual hours, row 1" });
    cell.textContent = "9 to 5";
    fireEvent.input(cell);
    fireEvent.blur(document.querySelector(".cv-text")!);
    await waitFor(() => expect(blocks().find((b) => b.id === "b_hours")).toMatchObject({ rows: [["Monday to Friday", "9 to 5", "12 pm – 6 pm"], expect.anything(), expect.anything()] }));
  });

  it("only shows when nothing can be changed", () => {
    render(<Page readOnly />);
    expect(document.querySelector('[contenteditable="true"]')).toBeNull();
    const [one] = document.querySelectorAll<HTMLElement>(".cv-change");
    act(() => choose(null));
    fireEvent.click(one);
    expect(one.hasAttribute("aria-current")).toBe(false);
  });
});
