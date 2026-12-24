import { act, cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasDoc, SourcePage } from "@cocoon/shared";

const store = vi.hoisted(() => ({ sourceUrl: vi.fn(), setSelection: vi.fn() }));
const reader = vi.hoisted(() => ({ outcome: null as unknown, destroy: vi.fn(async () => undefined) }));

vi.mock("../../../client/store.js", () => ({
  client: () => ({ sourceUrl: store.sourceUrl }),
  setSelection: store.setSelection,
  useLocale: () => "en",
  useSettings: () => ({ locale: "en" }),
}));
vi.mock("./pdf.js", () => ({
  openPdf: () => ({ promise: Promise.reject(reader.outcome), destroy: reader.destroy }),
  troubleOf: (error: Error) => (error.name === "PasswordException" ? "password" : "damaged"),
}));

import { tell } from "../../areas.js";
import { SourceViewer } from "./SourceViewer.js";

// The reader of PDFs comes in its own piece: the first time, a busy computer takes a while.
configure({ asyncUtilTimeout: 20_000 });
vi.setConfig({ testTimeout: 40_000 });

const PAGES: SourcePage[] = [
  { number: 1, text: "First page about the roof.", ocr: false },
  { number: 2, text: "Total 1 482,50 $ for the roof.", ocr: true },
];

function open(pages = PAGES, mime = "application/pdf") {
  const doc = {
    id: "d1", title: "report.pdf", origin: "file", sourcePath: "/a/report.pdf", savedPath: null, revision: 1, savedRevision: 1,
    content: { kind: "source", mime, pages }, warnings: [], createdAt: "", updatedAt: "", canUndo: false, canRedo: false,
  } as CanvasDoc;
  return render(<SourceViewer doc={doc} sessionId="s" changeSets={[]} readOnly />);
}

beforeEach(() => {
  reader.outcome = Object.assign(new Error("no"), { name: "PasswordException" });
  store.sourceUrl.mockResolvedValue("blob:one");
  store.setSelection.mockClear();
  URL.revokeObjectURL = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openText() {
  const all = open();
  fireEvent.click(await screen.findByRole("button", { name: "Show the text" }));
  await screen.findByText("Page 1 of 2");
  return all;
}

describe("SourceViewer", () => {
  it("says that a PDF is locked, and frees the address when it leaves", async () => {
    const { unmount } = open();
    await screen.findByText("This PDF is protected by a password");
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:one");
    expect(reader.destroy).toHaveBeenCalled();
  });

  it("says that a file is damaged, without offering a text it does not have", async () => {
    reader.outcome = new Error("bad");
    open([{ number: 1, text: " ", ocr: false }]);
    await screen.findByText("This file cannot be shown");
    expect(screen.queryByRole("button", { name: "Show the text" })).toBeNull();
  });

  it("tries again when the file could not be reached", async () => {
    store.sourceUrl.mockRejectedValueOnce(new Error("off"));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByText("This PDF is protected by a password");
    expect(store.sourceUrl).toHaveBeenCalledTimes(2);
  });

  it("shows the text found, and warns only where it was read by OCR", async () => {
    await openText();
    expect(screen.getAllByText("Read by OCR, check important figures")).toHaveLength(1);
  });

  it("searches with Mod+F, counts, and goes round", async () => {
    const { container } = await openText();
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const field = await screen.findByRole("searchbox");
    fireEvent.change(field, { target: { value: "ROOF" } });
    await waitFor(() => expect(container.querySelector(".cv-src-count")?.textContent).toBe("1 of 2"));
    fireEvent.keyDown(field, { key: "Enter" });
    expect(container.querySelector(".cv-src-count")?.textContent).toBe("2 of 2");
    expect(container.querySelector("[data-page='2'] mark[data-current]")?.textContent).toBe("roof");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(container.querySelector(".cv-src-count")?.textContent).toBe("1 of 2");
  });

  it("goes to the words of a source and says so; without them, to the page", async () => {
    const { container } = await openText();
    act(() => tell("reveal", { docId: "d1", page: 2, excerpt: "total 1482,50 $" }));
    await screen.findByText("Page 2. The words quoted are highlighted.");
    expect(container.querySelector("mark[data-current]")?.textContent).toBe("Total 1 482,50 $");
    act(() => tell("reveal", { docId: "d1", page: 1 }));
    await screen.findByText("Page 1. The source is on this page.");
    expect(container.querySelector("[data-page='1']")?.hasAttribute("data-edge")).toBe(true);
    act(() => tell("reveal", { docId: "other", page: 2 }));
    expect(screen.getByText("Page 1. The source is on this page.")).toBeTruthy();
  });

  it("gives the words selected to the conversation", async () => {
    const { container } = await openText();
    const words = container.querySelector("[data-page='1'] p")!;
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10);
    act(() => {
      document.getSelection()!.selectAllChildren(words);
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect(store.setSelection).toHaveBeenLastCalledWith({ docId: "d1", text: "First page about the roof." });
    expect(await screen.findByRole("button", { name: "Ask about this" })).toBeTruthy();
  });
});
