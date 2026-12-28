import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppState, type Bilingual, type ChangeSet, type ChatMessage, type Difference, type GatewayEvent, type SessionDetail } from "@cocoon/shared";
import { startStore } from "../../client/store.js";
import type { CocoonClient } from "../../client/types.js";
import { hear } from "../areas.js";
import { Chat } from "./Chat.js";
import { placeOfChange } from "./ChangeCard.js";
import { placeOf } from "./Sources.js";

// A machine that builds at the same time is slow; the time is not what is tested.
vi.setConfig({ testTimeout: 30_000 });

vi.mock("./Composer.js", () => ({ Composer: () => <textarea aria-label="composer" /> }));
vi.mock("../devices/Devices.js", () => ({ PairDialog: () => null }));

const at = "2026-01-01T00:00:00.000Z";
const both = (en: string) => ({ en, fr: `${en} fr` });
const say = (id: string, role: "user" | "assistant", text: string, more: Partial<ChatMessage> = {}): ChatMessage => ({
  id, sessionId: "s", role, text, createdAt: at, status: "done", steps: [], citations: [], attachments: [], ...more,
});
const changes: ChangeSet = {
  id: "c", docId: "d", sessionId: "s", messageId: "a1", baseRevision: 1, summary: "", createdAt: at,
  changes: ["accepted", "pending", "pending"].map((status, i) => ({
    id: `x${i}`, op: { op: "delete_block", blockId: `b${i}` }, before: "", after: "", status: status as "pending",
  })),
};
const session = (messages: ChatMessage[], more: Partial<SessionDetail> = {}): SessionDetail => ({
  id: "s", title: "Lease", createdAt: at, updatedAt: at, origin: "browser", pinned: false, running: false, activeDocId: null,
  docs: [{ id: "d", title: "Lease 2026", kind: "text", origin: "draft", sourcePath: null, updatedAt: at, unsaved: false }],
  messages, changeSets: [], approvals: [], ...more,
});

let emit: (event: GatewayEvent) => void;
const fake = { session: vi.fn(), retry: vi.fn(), send: vi.fn(), patchSession: vi.fn(), deleteSession: vi.fn(), prepareModel: vi.fn(), undoRemembered: vi.fn(), answerOffer: vi.fn() };

async function open(detail: SessionDetail, more: Partial<AppState> = {}, place: "alone" | "foot" = "alone") {
  fake.session.mockResolvedValue(detail);
  const state = {
    version: "1", settings: DEFAULT_SETTINGS, sessions: [], devices: [], examples: [], connectors: [], plugins: [], grants: [],
    model: { ready: false }, me: { deviceId: "x", kind: "browser", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } },
    host: { nativePicker: false, pdf: false, reveal: false }, ...more,
  } as unknown as AppState;
  await startStore({ ...fake, state: async () => state, events: (on: typeof emit) => ((emit = on), () => undefined) } as unknown as CocoonClient);
  const view = render(<Chat sessionId="s" place={place} />);
  await waitFor(() => expect(document.querySelector(".ch-log")).not.toBeNull());
  return view;
}

beforeEach(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as never;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Chat", () => {
  it("proposes three requests and puts the one pressed in the composer", async () => {
    await open(session([], { activeDocId: null }));
    const heard = vi.fn();
    const stop = hear("compose", heard);
    fireEvent.click(screen.getByText("Make a monthly budget with totals"));
    stop();
    expect(heard).toHaveBeenCalledWith({ text: "Make a monthly budget with totals", focus: true });
  });

  it("says what happens now in one line, and reads the finished answer once", async () => {
    const writing = say("a1", "assistant", "", { status: "streaming" });
    await open(session([say("u1", "user", "Hello"), writing]));
    expect(screen.getByText("Working")).toBeTruthy();
    act(() => emit({ type: "step", sessionId: "s", messageId: "a1", step: { id: "1", kind: "read", label: both("Reading budget.xlsx"), status: "running", startedAt: at } }));
    expect(screen.getByRole("button", { name: /Reading budget\.xlsx/ }).getAttribute("aria-expanded")).toBe("false");
    const live = document.querySelector("[aria-live='polite']")!;
    expect(live.textContent).toBe("");
    act(() => emit({ type: "message", message: { ...writing, text: "It is **done**.", status: "done" } }));
    expect(live.textContent).toBe("Cocoon. It is done.");
    expect(document.querySelector(".ch-md strong")!.textContent).toBe("done");
  });

  it("opens a source where it stands, and says the same one once", async () => {
    const citation = { sourcePath: "/r.pdf", fileName: "report.pdf", location: "page 3", excerpt: "x" };
    await open(session([say("a1", "assistant", "Yes", { citations: [citation, { ...citation }] })]));
    const heard = vi.fn();
    const stop = hear("citation", heard);
    fireEvent.click(screen.getByRole("button", { name: "report.pdf, page 3" }));
    stop();
    expect(heard).toHaveBeenCalledWith({ sessionId: "s", citation });
  });

  it("goes to the message that a source names, marks it, and a reload does not go there again", async () => {
    const shown = vi.fn();
    Element.prototype.scrollIntoView = shown;
    window.location.hash = "#/s/s?a1";
    await open(session([say("u1", "user", "The deposit?"), say("a1", "assistant", "It is $500."), say("u2", "user", "Thanks"), say("a2", "assistant", "Good.")]));
    const one = document.querySelector<HTMLElement>("[data-message='a1']")!;
    expect(one.dataset.sought).toBe("");
    expect(document.activeElement).toBe(one);
    expect(shown.mock.contexts[0]).toBe(one);
    expect(window.location.hash).toBe("#/s/s");
    // Pressed again, from the same page.
    act(() => {
      window.location.hash = "#/s/s?u1";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(document.activeElement?.getAttribute("data-message")).toBe("u1");
    expect(one.dataset.sought).toBeUndefined();
    window.location.hash = "";
  });

  it("says what is remembered, with the way back", async () => {
    const kept = say("a1", "assistant", "", { remembered: { id: "m1", text: "the office closes at 4 pm", where: "memory" } });
    await open(session([say("u1", "user", "Remember that the office closes at 4 pm"), kept]));
    screen.getByText("Remembered: the office closes at 4 pm.");
    fake.undoRemembered.mockResolvedValue({ ...kept, remembered: { ...kept.remembered, undone: true } });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText("Not remembered.");
    expect(fake.undoRemembered).toHaveBeenCalledExactlyOnceWith("a1");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("says what is forgotten, with the way back", async () => {
    const gone = say("a1", "assistant", "", { forgotten: { id: "m1", text: "My colleague is Ana Roy", createdAt: "2026-12-27T12:00:00Z" } });
    await open(session([say("u1", "user", "Forget Ana"), gone]));
    screen.getByText("Forgotten: My colleague is Ana Roy.");
    fake.undoRemembered.mockResolvedValue({ ...gone, forgotten: { ...gone.forgotten, undone: true } });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText("Still remembered.");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("names the page of the settings that keeps a word to use", async () => {
    await open(session([say("a1", "assistant", "", { remembered: { id: "w1", text: "Always say “client”, not “customer”", where: "writing" } })]));
    screen.getByText("Kept in “Signature and vocabulary”: Always say “client”, not “customer”.");
  });

  it("offers to remember, once, under the last answer only", async () => {
    const offered = say("a1", "assistant", "It is signed.", { offer: { id: "o", text: "Always sign “The team”?" } });
    await open(session([offered]));
    fake.answerOffer.mockResolvedValue({ ...offered, offer: { ...offered.offer, answer: "no" } });
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    await waitFor(() => expect(screen.queryByText("Always sign “The team”?")).toBeNull());
    expect(fake.answerOffer).toHaveBeenCalledExactlyOnceWith("a1", "no");
    cleanup();
    await open(session([offered, say("u2", "user", "Thanks"), say("a2", "assistant", "Done.")]));
    expect(screen.queryByText("Always sign “The team”?")).toBeNull();
  });

  it("names the memory an answer comes from, and says when a conversation has none", async () => {
    const used = [{ id: "m1", text: "x", createdAt: "2025-12-27T12:00:00Z" }, { id: "m2", text: "y", createdAt: "2025-12-27T13:00:00Z" }];
    await open(session([say("a1", "assistant", "At 4 pm.", { used })], { memory: false }));
    screen.getByText("Without memory");
    fireEvent.click(screen.getByRole("button", { name: /^Memory, .*2025$/ }));
    expect(window.location.hash).toBe("#/settings/memory?m1&m2");
    window.location.hash = "";
  });

  describe("two versions compared", () => {
    const cite = (fileName: string, page: number) => ({ sourcePath: `/${fileName}`, fileName, location: `page ${page}`, excerpt: "x" });
    const file = (fileName: string) => ({ sourcePath: `/${fileName}`, fileName });
    const added = (n: number) => ({ id: `${n}`, kind: "added" as const, before: "", after: `Line ${n}`, to: cite("new.docx", n) });
    const answer = (differences: Difference[], notes: Bilingual[] = []) =>
      say("a1", "assistant", "It costs more.", { compared: { before: file("old.docx"), after: file("new.docx"), differences, notes } });
    const rent = { id: "r", kind: "changed" as const, say: "The rent goes up.", before: "A rent of $1,240 a month.", after: "A rent of $1,300 a month.", from: cite("old.docx", 1), to: cite("new.docx", 2) };
    const gone = { id: "g", kind: "removed" as const, before: "Heating is included.", after: "", from: cite("old.docx", 3) };

    it("says each difference, and shows it in the new version, or in the old one when it is gone", async () => {
      await open(session([answer([rent, gone])]));
      expect(screen.getByText(/old\.docx/).textContent).toContain("2 differences");
      expect([...document.querySelectorAll(".ch-diffs del, .ch-diffs ins")].map((one) => one.textContent)).toEqual(["1,240", "1,300", "Heating is included."]);
      const heard = vi.fn();
      const stop = hear("citation", heard);
      fireEvent.click(screen.getByRole("button", { name: /The rent goes up/ }));
      fireEvent.click(screen.getByRole("button", { name: /Removed · page 3/ }));
      stop();
      expect(heard.mock.calls.map(([one]) => one.citation)).toEqual([rent.to, gone.from]);
    });

    it("says where moved words were and are, and marks none of them", async () => {
      const words = "Heating is included.";
      await open(session([answer([{ id: "m", kind: "moved", before: words, after: words, from: cite("old.docx", 3), to: cite("new.docx", 5) }])]));
      expect(screen.getByRole("button", { name: /Moved · page 3 → page 5/ }).querySelector("del, ins")).toBeNull();
      expect(screen.getAllByText(words)).toHaveLength(1);
    });

    it("copies what came and what went with a word for each", async () => {
      const writeText = vi.fn(async (_text: string) => undefined);
      vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
      const moved = { id: "m", kind: "moved" as const, before: "Same.", after: "Same.", from: cite("old.docx", 1), to: cite("new.docx", 2) };
      await open(session([answer([rent, gone, added(1), moved])]));
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy" })));
      vi.unstubAllGlobals();
      expect(writeText.mock.calls[0][0].split("\n")).toEqual([
        "It costs more.", "",
        "- The rent goes up. Changed: « A rent of $1,240 a month. » → « A rent of $1,300 a month. »",
        "- Removed: « Heating is included. »", "- Added: « Line 1 »", "- Moved: « Same. »",
      ]);
    });

    it("shows the first ones, then all", async () => {
      await open(session([answer(Array.from({ length: 40 }, (_, i) => added(i + 1)))]));
      expect(document.querySelectorAll(".ch-diffs > li")).toHaveLength(6);
      fireEvent.click(screen.getByRole("button", { name: "34 more" }));
      expect(document.querySelectorAll(".ch-diffs > li")).toHaveLength(40);
    });

    it("says that nothing differs, and what was not compared", async () => {
      await open(session([answer([], [both("Two pictures were not compared.")])]));
      expect(screen.getByText("The words are the same.")).toBeTruthy();
      expect(screen.getByText("Two pictures were not compared.")).toBeTruthy();
      expect(document.querySelector(".ch-diffs")).toBeNull();
    });
  });

  it("counts the changes, goes to the first that waits, and leaves the yes or no to the work", async () => {
    await open(session([say("a1", "assistant", "Here", { changeSetId: "c", docId: "d" })], { changeSets: [changes] }));
    expect(screen.getByText("3 changes proposed · 1 accepted · Lease 2026")).toBeTruthy();
    const heard = vi.fn();
    const stop = hear("reveal", heard);
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    stop();
    expect(heard).toHaveBeenCalledWith({ docId: "d", blockId: "b1", asked: true });
    expect(screen.queryByRole("button", { name: "Accept all" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject all" })).toBeNull();
  });

  it("never says that the person refused what a later answer took in", async () => {
    const taken = (n: number) => ({ ...changes, changes: changes.changes.map((one, i) => (i < n ? { ...one, status: "replaced" as const } : { ...one, status: "accepted" as const })) });
    const answer = [say("a1", "assistant", "Here", { changeSetId: "c", docId: "d" })];
    await open(session(answer, { changeSets: [taken(2)] }));
    expect(screen.getByText("1 accepted · Lease 2026")).toBeTruthy();
    cleanup();
    await open(session(answer, { changeSets: [taken(3)] }));
    expect(screen.queryByText(/Lease 2026/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  });

  it("tells once, under the last answer that names it, a proposal that waits again", async () => {
    await open(session(
      [say("a1", "assistant", "First", { changeSetId: "c", docId: "d" }), say("u2", "user", "Undo that"), say("a2", "assistant", "It waits again", { changeSetId: "c", docId: "d" })],
      { changeSets: [changes] },
    ));
    const line = screen.getByText("3 changes proposed · 1 accepted · Lease 2026");
    expect(line.closest("[data-message]")?.getAttribute("data-message")).toBe("a2");
  });

  it("counts as settled every answer whose proposal is decided in the document in sight", async () => {
    const answers = [say("a1", "assistant", "First", { changeSetId: "c", docId: "d" }), say("a2", "assistant", "It waits again", { changeSetId: "c", docId: "d" })];
    const settled = () => [...document.querySelectorAll("[data-settled]")].map((one) => one.getAttribute("data-message"));
    await open(session(answers, { activeDocId: "d", changeSets: [changes] }), {}, "foot");
    expect(settled()).toEqual([]);
    cleanup();
    await open(session(answers, { activeDocId: "d", changeSets: [{ ...changes, changes: changes.changes.map((one) => ({ ...one, status: "accepted" as const })) }] }), {}, "foot");
    expect(settled()).toEqual(["a1", "a2"]);
  });

  it("gives the next act for the reason of a failure", async () => {
    const failed = (code: "model_missing" | "connector_off" | "too_large") =>
      session([say("u1", "user", "Do it"), say("a1", "assistant", "", { status: "failed", error: { code, message: both("why") } })]);
    fake.prepareModel.mockResolvedValue(undefined);
    await open(failed("model_missing"));
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(fake.prepareModel).toHaveBeenCalled();
    act(() => emit({ type: "model", status: { ready: true } as AppState["model"], progress: null }));
    fake.retry.mockResolvedValue({ user: say("u1", "user", "Do it"), assistant: say("a2", "assistant", "", { status: "streaming" }) });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(fake.retry).toHaveBeenCalledWith("a1");
    cleanup();
    await open(failed("connector_off"));
    fireEvent.click(screen.getByRole("button", { name: "Open Connections" }));
    expect(window.location.hash).toBe("#/connections");
    cleanup();
    await open(failed("too_large"));
    const heard = vi.fn();
    const stop = hear("compose", heard);
    fireEvent.click(screen.getByRole("button", { name: "Edit request" }));
    stop();
    expect(heard).toHaveBeenCalledWith({ text: "Do it", attachments: [], focus: true });
  });

  it("renames in place; Escape changes nothing", async () => {
    await open(session([]));
    fake.patchSession.mockResolvedValue(session([], { title: "New lease" }));
    fireEvent.click(screen.getByRole("button", { name: "Rename “Lease”" }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Name" }), { key: "Escape" });
    expect(fake.patchSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Rename “Lease”" }));
    const field = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(field, { target: { value: " New lease " } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Rename “New lease”" })).toBeTruthy());
    expect(fake.patchSession).toHaveBeenCalledTimes(1);
    expect(fake.patchSession).toHaveBeenCalledWith("s", { title: "New lease" });
  });

  it("follows the end only when the reader is there", async () => {
    const writing = say("a1", "assistant", "a", { status: "streaming" });
    await open(session([say("u1", "user", "Hello"), writing]));
    const log = document.querySelector<HTMLElement>(".ch-log")!;
    let height = 1000;
    Object.defineProperties(log, { scrollHeight: { get: () => height }, clientHeight: { value: 300 } });
    log.scrollTop = 700;
    fireEvent.scroll(log);
    height = 1200;
    act(() => emit({ type: "message", message: { ...writing, text: "a b" } }));
    expect(log.scrollTop).toBe(1200);
    log.scrollTop = 200;
    fireEvent.scroll(log);
    act(() => emit({ type: "message", message: { ...writing, text: "a b c" } }));
    expect(log.scrollTop).toBe(200);
    fireEvent.click(screen.getByRole("button", { name: "New answer" }));
    expect(log.scrollTop).toBe(1200);
    expect(screen.queryByRole("button", { name: "New answer" })).toBeNull();
  });

  it("a phone can neither rename, delete nor try what it may not", async () => {
    await open(session([say("a1", "assistant", "Yes")]), { me: { deviceId: "p", kind: "phone", scope: { sessionId: "s", docId: null, canEdit: false, canApprove: false } } });
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("turns the last answer into a change with one press, and writes no second request", async () => {
    const asked = say("u1", "user", "We are 12, not 9");
    const answer = say("a1", "assistant", "Noted.", { mayChange: true });
    await open(session([asked, answer]));
    fake.send.mockResolvedValue({ user: asked, assistant: say("a2", "assistant", "", { status: "streaming" }) });
    const act_ = screen.getByRole("button", { name: "Change the document" });
    fireEvent.click(act_);
    fireEvent.click(act_);
    await waitFor(() => expect(document.querySelectorAll(".ch-message")).toHaveLength(3));
    expect(fake.send.mock.calls).toEqual([["s", { text: "", changes: "a1" }]]);
    expect(document.querySelectorAll("[data-mine]")).toHaveLength(1);
    // Under the last answer only, even before the gateway takes the offer back.
    expect(screen.queryByRole("button", { name: "Change the document" })).toBeNull();
  });

  it("offers the change again when it was refused, and never to someone who only reads", async () => {
    const messages = [say("u1", "user", "We are 12, not 9"), say("a1", "assistant", "Noted.", { mayChange: true })];
    await open(session(messages));
    fake.send.mockRejectedValue(new Error("busy"));
    const word = () => screen.queryByRole("button", { name: "Change the document" });
    fireEvent.click(word()!);
    await waitFor(() => expect(fake.send).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(word()?.getAttribute("aria-busy")).not.toBe("true"));
    fireEvent.click(word()!);
    await waitFor(() => expect(fake.send).toHaveBeenCalledTimes(2));
    cleanup();
    await open(session(messages), { me: { deviceId: "x", kind: "browser", scope: { sessionId: null, docId: null, canEdit: false, canApprove: false } } } as unknown as Partial<AppState>);
    expect(word()).toBeNull();
  });

  it("knows where a change stands and says a place in French", () => {
    const op = { op: "set_cells" as const, sheetId: "h", cells: [{ row: 1, col: 1, cell: null }, { row: 4, col: 27, cell: null }] };
    expect(placeOfChange("d", { id: "", op, before: "", after: "", status: "pending" })).toEqual({ docId: "d", range: { sheetId: "h", a1: "B2:AB5" } });
    expect(placeOf("page 3, line 12", "fr")).toBe("page 3, ligne 12");
    expect(placeOf("paragraphs 1–3", "fr")).toBe("paragraphes 1–3");
    expect(placeOf("lines 2–4, slide 5, cells 1", "fr")).toBe("lignes 2–4, diapositive 5, cellules 1");
  });
});
