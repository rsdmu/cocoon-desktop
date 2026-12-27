import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppState, type CanvasDoc, type Change, type ChangeSet, type SessionDetail } from "@cocoon/shared";
import { actions, startStore } from "../../client/store.js";
import { ClientError, type CocoonClient } from "../../client/types.js";
import { Toasts } from "@cocoon/kit";
import { hear, tell, type EditorProps } from "../areas.js";
import { runCommand } from "../shell/commands.js";
import { useCitations } from "./citations.js";
import { Canvas } from "./Canvas.js";
import { choose as chooseChange } from "./chosen.js";

/** As long as a person takes to see the next change: what comes sooner is a double press. */
const breath = () => act(() => new Promise((done) => setTimeout(done, 550)));

vi.mock("./text/TextEditor.js", () => ({ TextEditor: ({ doc, changeSets, readOnly }: EditorProps) => (
  <>
    <p data-testid="editor">{`${doc.id} ${readOnly ? "read" : "write"}`}</p>
    {changeSets.flatMap((set) => set.changes).map((one) => <i key={one.id} data-change={one.id} />)}
  </>
) }));
vi.mock("./source/SourceViewer.js", () => ({ SourceViewer: ({ doc }: EditorProps) => <p data-testid="editor">{doc.id}</p> }));

vi.setConfig({ testTimeout: 20_000 });

const at = "2026-12-24T10:00:00.000Z";
const text = (over: Partial<CanvasDoc> = {}): CanvasDoc => ({
  id: "d1", title: "Letter", origin: "file", sourcePath: "/Users/a/Letter.docx", savedPath: null, revision: 2, savedRevision: 1,
  content: { kind: "text", blocks: [{ id: "b1", type: "paragraph", runs: [{ text: "Hello" }], author: "source" }] },
  warnings: [], createdAt: at, updatedAt: at, canUndo: true, canRedo: false, ...over,
});
const change = (id: string): Change => ({
  id, op: { op: "delete_block", blockId: `b-${id}` }, before: `old ${id}`, after: "", status: "pending",
});

interface Scene { doc?: Partial<CanvasDoc>; changes?: Change[]; canEdit?: boolean; pdf?: boolean; phone?: boolean }

async function scene({ doc: over, changes = [], canEdit = true, pdf = true, phone = false }: Scene = {}) {
  let doc = text(over);
  let set: ChangeSet = { id: "s1", docId: "d1", sessionId: "c1", messageId: "m1", baseRevision: 1, summary: "", changes, createdAt: at };
  const summary = (one: CanvasDoc) => ({ id: one.id, title: one.title, kind: one.content.kind, origin: one.origin, sourcePath: one.sourcePath, updatedAt: at, unsaved: false });
  let session: SessionDetail = {
    id: "c1", title: "Talk", createdAt: at, updatedAt: at, origin: "desktop", pinned: false, running: false, activeDocId: "d1",
    docs: [summary(doc)], messages: [], changeSets: changes.length ? [set] : [], approvals: [],
  };
  const source: CanvasDoc = { ...text({ id: "d2", title: "Report", sourcePath: "/Users/a/Report.pdf" }), content: { kind: "source", mime: "application/pdf", pages: [] } };
  const app = {
    version: "1", settings: DEFAULT_SETTINGS, sessions: [session], connectors: [], plugins: [], devices: [], grants: [], examples: [], model: {},
    me: { deviceId: "me", kind: phone ? "phone" : "desktop", scope: { sessionId: phone ? "c1" : null, docId: null, canEdit, canApprove: !phone } },
    host: { nativePicker: false, pdf, reveal: true },
  } as unknown as AppState;
  const fake = {
    state: vi.fn(async () => app),
    events: vi.fn(() => () => undefined),
    session: vi.fn(async () => session),
    doc: vi.fn(async (id: string) => (id === "d2" ? source : doc)),
    patchSession: vi.fn(async (_id: string, values: { activeDocId?: string | null }) => (session = { ...session, activeDocId: values.activeDocId ?? null })),
    openDoc: vi.fn(async () => {
      session = { ...session, docs: [...session.docs, summary(source)] };
      return source;
    }),
    closeDoc: vi.fn(async () => undefined),
    applyOps: vi.fn(async (_id: string, _base: number, ops: Array<{ title?: string }>) => (doc = { ...doc, title: ops[0].title ?? doc.title, revision: doc.revision + 1 })),
    undo: vi.fn(async () => doc),
    redo: vi.fn(async () => doc),
    settle: vi.fn(async (_doc: string, _set: string, choice: { accept?: string[] | "all"; reject?: string[] | "all" }) => {
      const ids = choice.accept ?? choice.reject ?? [];
      const status = choice.accept ? ("accepted" as const) : ("rejected" as const);
      set = { ...set, changes: set.changes.map((c) => (c.status === "pending" && (ids === "all" || ids.includes(c.id)) ? { ...c, status } : c)) };
      return { doc, changeSet: set };
    }),
    save: vi.fn(async (_id: string, input: { path?: string }) => {
      const targetPath = input.path ?? "/Users/a/Cocoon/Letter.docx";
      doc = { ...doc, savedPath: targetPath, savedRevision: doc.revision };
      return { receipt: { targetPath, unsupportedWarnings: [] as string[] }, fileName: "Letter.docx", doc };
    }),
    download: vi.fn(async (): Promise<string[]> => []),
    history: vi.fn(async () => [{ id: "rev:1", at, label: { en: "Opened", fr: "Ouvert" }, kind: "revision" }]),
    restore: vi.fn(async () => doc),
    reveal: vi.fn(async () => undefined),
  };
  await startStore(fake as unknown as CocoonClient);
  await actions.openSession("c1");
  render(<><Page /><Toasts /></>);
  await screen.findByTestId("editor");
  return fake;
}

/** The page gives a place, at its foot, to what is decided. */
function Page() {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  // The page listens for what is quoted: it may hold no document yet.
  useCitations("c1");
  return <><Canvas sessionId="c1" decisions={place} earlier={false} onEarlier={() => undefined} /><div ref={setPlace} /></>;
}

/** The changes that are scrolled away. */
const away = new Set<string>();

beforeEach(() => {
  away.clear();
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly told: (entries: unknown[]) => void) {}
    observe(target: HTMLElement) {
      const isIntersecting = !away.has(target.dataset.change!);
      const box = { width: 100, height: isIntersecting ? 20 : 0 };
      this.told([{ target, isIntersecting, boundingClientRect: { width: 100, height: 20 }, intersectionRect: box }]);
    }
    disconnect() {}
  });
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal("ResizeObserver", class {
    constructor(private readonly told: (entries: Array<{ contentRect: { width: number } }>) => void) {}
    observe() { this.told([{ contentRect: { width: 900 } }]); }
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const choose = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("menuitem", { name }));

describe("Saving", () => {
  it("saves a copy the first time, then the same file again", async () => {
    const fake = await scene();
    press("Save a copy");
    await waitFor(() => expect(fake.save).toHaveBeenCalledWith("d1", { mode: "copy", marked: false, format: "docx" }));
    await screen.findByText("Saved as Letter.docx, in Cocoon");
    await act(async () => void runCommand("save"));
    await waitFor(() => expect(fake.save).toHaveBeenLastCalledWith("d1", { mode: "overwrite", path: "/Users/a/Cocoon/Letter.docx", marked: false, format: "docx" }));
  });

  it("says with the name what the file could not take, and keeps it said", async () => {
    const fake = await scene();
    const saved = fake.save.getMockImplementation()!;
    fake.save.mockImplementationOnce(async (...given: Parameters<typeof saved>) => {
      const result = await saved(...given);
      return { ...result, receipt: { ...result.receipt, unsupportedWarnings: ["A picture could not be added."] } };
    });
    press("Save a copy");
    const told = await screen.findByText("Saved as Letter.docx, in Cocoon. A picture could not be added.");
    expect(told.closest(".ct-toast-warning")).not.toBeNull();
  });

  it("names the file and its backup before it writes over the original", async () => {
    const fake = await scene();
    press("More");
    await choose(/Replace the original/);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Letter.docx");
    expect(dialog.textContent).toContain("The present file stays in History");
    expect(fake.save).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(fake.save).toHaveBeenCalledWith("d1", { mode: "overwrite", path: "/Users/a/Letter.docx", format: "docx" }));
  });

  it("offers a copy when the file changed elsewhere", async () => {
    const fake = await scene({ doc: { savedPath: "/Users/a/Letter.docx" } });
    fake.save.mockRejectedValueOnce(new ClientError("stale", { en: "Changed", fr: "Modifié" }));
    press("Save");
    const dialog = await screen.findByRole("dialog", { name: "This file changed elsewhere" });
    expect(within(dialog).getByRole("button", { name: "Reopen" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save a copy" }));
    await waitFor(() => expect(fake.save).toHaveBeenLastCalledWith("d1", { mode: "copy", format: "docx" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says what an exported file could not take", async () => {
    const fake = await scene();
    fake.download.mockResolvedValueOnce(["A picture could not be added."]);
    press("More");
    await choose("PDF");
    const said = await screen.findByText("Exported: PDF. A picture could not be added.");
    expect(said.closest(".ct-toast-warning")).not.toBeNull();
  });

  it("exports a PDF by the window, or prints it when the window cannot", async () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    const fake = await scene();
    press("More");
    await choose("PDF");
    await waitFor(() => expect(fake.download).toHaveBeenCalledWith("d1", "pdf", undefined));
    expect(print).not.toHaveBeenCalled();
    cleanup();
    const other = await scene({ pdf: false });
    press("More");
    await choose("PDF");
    expect(print).toHaveBeenCalledTimes(1);
    expect(other.download).not.toHaveBeenCalled();
  });
});

describe("Proposals", () => {
  it("goes from one to the next, accepts one, and says what is left", async () => {
    const fake = await scene({ changes: [change("1"), change("2"), change("3")] });
    const shown: string[] = [];
    const stop = hear("reveal", ({ blockId }) => shown.push(blockId ?? ""));
    const bar = screen.getByTestId("cv-review");
    expect(bar.textContent).toContain("1 of 3");
    press("Next change");
    expect(bar.textContent).toContain("2 of 3");
    await act(async () => void runCommand("acceptChange"));
    await waitFor(() => expect(fake.settle).toHaveBeenCalledWith("d1", "s1", { accept: ["2"] }));
    await screen.findByText("Change accepted. 2 changes left.");
    expect(shown).toEqual(["b-2", "b-3"]);
    await act(async () => void runCommand("rejectChange"));
    expect(fake.settle).toHaveBeenCalledTimes(1);
    await breath();
    await act(async () => void runCommand("rejectChange"));
    await waitFor(() => expect(fake.settle).toHaveBeenLastCalledWith("d1", "s1", { reject: ["3"] }));
    stop();
  });

  it("gives all of them back by one undo, and leaves when none waits", async () => {
    const fake = await scene({ changes: [change("1"), change("2")] });
    press("Accept all");
    await screen.findByText("All changes accepted");
    expect(screen.queryByTestId("cv-review")).toBeNull();
    const toast = screen.getByText("All changes accepted").closest("li, [class*='toast']") as HTMLElement;
    fireEvent.click(within(toast).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(fake.undo).toHaveBeenCalledTimes(1));
  });

  it("speaks of one change when there was one", async () => {
    await scene({ changes: [change("1")] });
    press("Accept");
    await screen.findByText("Change accepted");
  });

  it("decides the one that is shown by its own word", async () => {
    const fake = await scene({ changes: [change("1"), change("2")] });
    press("Next change");
    press("Reject");
    await waitFor(() => expect(fake.settle).toHaveBeenCalledWith("d1", "s1", { reject: ["2"] }));
  });

  it("decides the one that was pressed in the document, then the one after it", async () => {
    const fake = await scene({ changes: [change("1"), change("2"), change("3")] });
    act(() => chooseChange("3"));
    expect(screen.getByTestId("cv-review").textContent).toContain("3 of 3");
    act(() => chooseChange("2"));
    press("Accept");
    await waitFor(() => expect(fake.settle).toHaveBeenCalledWith("d1", "s1", { accept: ["2"] }));
    await waitFor(() => expect(screen.getByTestId("cv-review").textContent).toContain("2 of 2"));
    await breath();
    press("Reject");
    await waitFor(() => expect(fake.settle).toHaveBeenLastCalledWith("d1", "s1", { reject: ["3"] }));
  });

  it("shows the first one when they come", async () => {
    const shown: string[] = [];
    const stop = hear("reveal", ({ blockId }) => shown.push(blockId ?? ""));
    await scene({ changes: [change("1"), change("2")] });
    expect(shown[0]).toBe("b-1");
    stop();
  });

  it("decides nothing that is not in sight: it is shown first, by the word and by the keys", async () => {
    away.add("1");
    const fake = await scene({ changes: [change("1")] });
    const shown: string[] = [];
    const stop = hear("reveal", ({ blockId }) => shown.push(blockId ?? ""));
    // Before the word has changed, a press shows it too.
    press("Accept");
    await act(async () => void runCommand("acceptChange"));
    expect(shown).toEqual(["b-1", "b-1"]);
    const show = await screen.findByRole("button", { name: "Show the change" });
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    fireEvent.click(show);
    expect(shown).toHaveLength(3);
    expect(fake.settle).not.toHaveBeenCalled();
    stop();
  });

  it("says in words what no editor draws, then lets it be decided", async () => {
    const fake = await scene({ changes: [{ ...change("1"), op: { op: "set_title", title: "Offer" }, before: "Letter", after: "Offer" }] });
    const bar = screen.getByTestId("cv-review");
    expect([bar.querySelector("del")!.textContent, bar.querySelector("ins")!.textContent]).toEqual(["Letter", "Offer"]);
    press("Accept");
    await waitFor(() => expect(fake.settle).toHaveBeenCalledTimes(1));
  });

  it("quotes where the words of a change were read, and leads there", async () => {
    const card = { sourcePath: "/Users/a/Card.pdf", fileName: "Card.pdf", location: "page 1", excerpt: "Phone: 514 555-0199" };
    await scene({ changes: [{ ...change("1"), sources: [card] }, change("2")] });
    const heard = vi.fn();
    const stop = hear("citation", heard);
    const from = within(screen.getByTestId("cv-review")).getByRole("list", { name: "Read from" });
    fireEvent.click(within(from).getByRole("button", { name: /514 555-0199.*Card\.pdf, page 1/ }));
    stop();
    expect(heard).toHaveBeenCalledWith({ sessionId: "c1", citation: card });
    press("Next change");
    expect(screen.queryByRole("list", { name: "Read from" })).toBeNull();
  });

  it("puts Save away while they wait", async () => {
    await scene({ changes: [change("1")] });
    expect(screen.queryByTestId("cv-save")).toBeNull();
    press("Accept");
    await screen.findByTestId("cv-save");
  });

  it("are not offered to someone who may only look", async () => {
    await scene({ changes: [change("1")], canEdit: false });
    expect(screen.getByTestId("editor").textContent).toBe("d1 read");
    expect(screen.queryByTestId("cv-review")).toBeNull();
    expect(screen.queryByTestId("cv-save")).toBeNull();
    expect(screen.queryByRole("button", { name: /Rename/ })).toBeNull();
    expect(document.body.textContent).toContain("View only");
  });
});

describe("The frame", () => {
  it("renames in place, and Escape gives the old name back", async () => {
    const fake = await scene();
    press(/Rename: Letter/);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Other" } });
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Escape" });
    press(/Rename: Letter/);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Offer" } });
    fireEvent.keyDown(screen.getByLabelText("Name"), { key: "Enter" });
    await screen.findByRole("button", { name: /Rename: Offer/ });
    await waitFor(() => expect(fake.applyOps).toHaveBeenCalledWith("d1", 2, [{ op: "set_title", title: "Offer" }], false));
  });

  it("asks before it closes work no file has", async () => {
    const fake = await scene();
    press("More");
    await choose("Close");
    await screen.findByRole("dialog");
    expect(fake.closeDoc).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getAllByRole("button", { name: "Close" }).at(-1) as HTMLElement);
    await waitFor(() => expect(fake.closeDoc).toHaveBeenCalledWith("d1", "c1"));
  });

  it("restores a version", async () => {
    const fake = await scene();
    press("More");
    await choose("History");
    await screen.findByText("Opened");
    press("Restore");
    await waitFor(() => expect(fake.restore).toHaveBeenCalledWith("d1", "rev:1"));
    await screen.findByText("Version restored");
  });

  it("opens a quoted file and shows the page once its viewer stands", async () => {
    const fake = await scene();
    const seen = vi.fn();
    const stop = hear("reveal", seen);
    await act(async () => tell("citation", { sessionId: "c1", citation: { sourcePath: "/Users/a/Report.pdf", fileName: "Report.pdf", location: "page 3, line 12", excerpt: "the roof" } }));
    await waitFor(() => expect(screen.getByTestId("editor").textContent).toBe("d2"));
    expect(fake.openDoc).toHaveBeenCalledWith("c1", { path: "/Users/a/Report.pdf" });
    await waitFor(() => expect(seen).toHaveBeenCalledWith({ docId: "d2", page: 3, excerpt: "the roof" }));
    stop();
  });

  it("brings on the page a document of the request that is not there, at its place", async () => {
    const fake = await scene();
    await act(async () => tell("citation", { sessionId: "c1", citation: { sourcePath: "/Users/a/Report.pdf", fileName: "Report.pdf", location: "page 3", excerpt: "the roof" } }));
    await waitFor(() => expect(screen.getByTestId("editor").textContent).toBe("d2"));
    const seen = vi.fn();
    const stop = hear("reveal", seen);
    await act(async () => tell("reveal", { docId: "d1", blockId: "b-1", asked: true }));
    await waitFor(() => expect(screen.getByTestId("editor").textContent).toContain("d1"));
    expect(fake.patchSession).toHaveBeenLastCalledWith("c1", { activeDocId: "d1" });
    await waitFor(() => expect(seen).toHaveBeenCalledTimes(2));
    expect(seen).toHaveBeenLastCalledWith({ docId: "d1", blockId: "b-1" });
    // On the page, it is its editor that answers.
    const asked = fake.patchSession.mock.calls.length;
    await act(async () => tell("reveal", { docId: "d1", blockId: "b-1", asked: true }));
    expect(fake.patchSession).toHaveBeenCalledTimes(asked);
    stop();
  });

  it("shows the words of a quoted file on a phone, which cannot open it", async () => {
    const fake = await scene({ phone: true });
    await act(async () => tell("citation", { sessionId: "c1", citation: { sourcePath: "Report.pdf", fileName: "Report.pdf", location: "page 3", excerpt: "the roof" } }));
    await screen.findByText("« the roof »");
    expect(fake.openDoc).not.toHaveBeenCalled();
  });

  it("folds what the opener could not keep", async () => {
    await scene({ doc: { warnings: [{ en: "Macros were left out.", fr: "Les macros ont été laissées de côté." }] } });
    expect(screen.queryByText("Macros were left out.")).toBeNull();
    press("One part of this file is not shown");
    expect(screen.getByText("Macros were left out.")).toBeTruthy();
  });
});
