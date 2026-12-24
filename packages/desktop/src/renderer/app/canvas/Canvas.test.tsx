import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppState, type CanvasDoc, type Change, type ChangeSet, type SessionDetail } from "@cocoon/shared";
import { actions, startStore } from "../../client/store.js";
import { ClientError, type CocoonClient } from "../../client/types.js";
import { Toasts } from "@cocoon/kit";
import { hear, tell, type EditorProps } from "../areas.js";
import { runCommand } from "../shell/commands.js";
import { Canvas } from "./Canvas.js";

vi.mock("./text/TextEditor.js", () => ({ TextEditor: ({ doc, readOnly }: EditorProps) => <p data-testid="editor">{`${doc.id} ${readOnly ? "read" : "write"}`}</p> }));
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

interface Scene { doc?: Partial<CanvasDoc>; changes?: Change[]; canEdit?: boolean; pdf?: boolean }

async function scene({ doc: over, changes = [], canEdit = true, pdf = true }: Scene = {}) {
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
    me: { deviceId: "me", kind: "desktop", scope: { sessionId: null, docId: null, canEdit, canApprove: true } },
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
      return { receipt: { targetPath }, fileName: "Letter.docx", doc };
    }),
    download: vi.fn(async () => undefined),
    history: vi.fn(async () => [{ id: "rev:1", at, label: { en: "Opened", fr: "Ouvert" }, kind: "revision" }]),
    restore: vi.fn(async () => doc),
    reveal: vi.fn(async () => undefined),
  };
  await startStore(fake as unknown as CocoonClient);
  await actions.openSession("c1");
  render(<><Canvas sessionId="c1" /><Toasts /></>);
  await screen.findByTestId("editor");
  return fake;
}

beforeEach(() => {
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
    await screen.findByText("Saved as Letter.docx");
    await act(async () => void runCommand("save"));
    await waitFor(() => expect(fake.save).toHaveBeenLastCalledWith("d1", { mode: "overwrite", path: "/Users/a/Cocoon/Letter.docx", marked: false, format: "docx" }));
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
    await waitFor(() => expect(fake.settle).toHaveBeenLastCalledWith("d1", "s1", { reject: ["3"] }));
    stop();
  });

  it("settles all of them at once, says it, and leaves when none waits", async () => {
    await scene({ changes: [change("1"), change("2")] });
    press("Accept all");
    await screen.findByText("All changes accepted");
    expect(screen.queryByTestId("cv-review")).toBeNull();
  });

  it("of several requests are one act: one undo takes all of them back, even after other edits", async () => {
    const fake = await scene({ changes: [change("1")] });
    const at = (n: number, words: string) => {
      const doc = text({ revision: n });
      return { ...doc, content: { kind: "text", blocks: [{ id: "b1", type: "paragraph", runs: [{ text: words }], author: "source" }] } } as CanvasDoc;
    };
    const set = (id: string) => ({ id, docId: "d1", sessionId: "c1", messageId: "m1", baseRevision: 1, summary: "", changes: [], createdAt: "" }) as ChangeSet;
    fake.settle.mockResolvedValueOnce({ doc: at(3, "one"), changeSet: set("s1") }).mockResolvedValueOnce({ doc: at(4, "two"), changeSet: set("s2") });
    await actions.settleAll("d1", ["s1", "s2"], "accept");
    // Something else is written, then taken back: it is a step of its own.
    fake.applyOps.mockResolvedValueOnce(at(5, "three"));
    await actions.edit("d1", [{ op: "set_title", title: "x" }]);
    fake.undo.mockResolvedValueOnce(at(6, "two")).mockResolvedValueOnce(at(7, "one")).mockResolvedValueOnce(at(8, "Hello"));
    await actions.undo("d1");
    expect(fake.undo).toHaveBeenCalledTimes(1);
    await actions.undo("d1");
    expect(fake.undo).toHaveBeenCalledTimes(3);
    fake.redo.mockResolvedValueOnce(at(9, "one")).mockResolvedValueOnce(at(10, "two"));
    await actions.redo("d1");
    expect(fake.redo).toHaveBeenCalledTimes(2);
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
    await waitFor(() => expect(fake.applyOps).toHaveBeenCalledWith("d1", 2, [{ op: "set_title", title: "Offer" }]));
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

  it("folds what the opener could not keep", async () => {
    await scene({ doc: { warnings: [{ en: "Macros were left out.", fr: "Les macros ont été laissées de côté." }] } });
    expect(screen.queryByText("Macros were left out.")).toBeNull();
    press("One part of this file is not shown");
    expect(screen.getByText("Macros were left out.")).toBeTruthy();
  });
});
