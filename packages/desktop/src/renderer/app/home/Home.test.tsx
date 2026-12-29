import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS, MODEL_TIERS, type AppState, type CanvasDoc, type FileGrant, type GatewayEvent, type MemoryLine, type ModelReadinessStatus, type SessionDetail,
  type SessionSummary, type Settings,
} from "@cocoon/shared";
import { startStore } from "../../client/store.js";
import { ClientError, type CocoonClient } from "../../client/types.js";
import { changeDraft, readDraft } from "../chat/composer/drafts.js";
import { runCommand } from "../shell/commands.js";
import { Home } from "./Home.js";

type Item = { id: string; label: string; why?: string; onPress: () => void };
vi.mock("../chat/Composer.js", () => ({
  Composer: ({ onSent, begin }: { onSent: (id: string) => void; begin: { items: Item[]; busy: boolean } }) => (
    <>
      <button type="button" onClick={() => onSent("s_sent")}>send words</button>
      {begin.items.map((one) => <button key={one.id} type="button" aria-busy={begin.busy || undefined} onClick={() => !one.why && one.onPress()}>{one.label}</button>)}
    </>
  ),
}));

const model: ModelReadinessStatus = {
  ready: true, recommendedTier: "medium", recommendedVariantId: "v", activeTier: "medium", activeVariantId: "v", activeQuantization: null,
  installedModelPresent: true, runtimePresent: true, canUpgradePrecision: false, upgradeTargetQuantization: null, canRollback: false,
  rollbackCount: 0, warningsEn: [], warningsFr: [], freeDiskGb: 100, totalRamGb: 16, keptBytes: 0,
};
const session = (id: string, title: string, day: number, more: Partial<SessionSummary> = {}): SessionSummary => ({
  id, title, createdAt: `2026-01-0${day}T10:00:00Z`, updatedAt: `2026-01-0${day}T10:00:00Z`, origin: "desktop", pinned: false, running: false,
  activeDocId: null, docs: [], ...more,
});
const letter: CanvasDoc = {
  id: "d1", title: "Letter", origin: "draft", sourcePath: null, savedPath: null, revision: 1, savedRevision: 0,
  content: { kind: "text", blocks: [{ id: "b1", type: "heading", level: 1, runs: [{ text: "Notice of works" }], author: "user" }] },
  warnings: [], createdAt: "2026-01-01T10:00:00Z", updatedAt: "2026-01-01T10:00:00Z", canUndo: false, canRedo: false,
};
const grant: FileGrant = { id: "g1", path: "/Users/ana/Documents/Budget", kind: "directory", grantedAt: "2026-01-01T10:00:00Z", readOnly: true };
const sessions = [
  session("s1", "Library notice", 2, { activeDocId: "d1", docs: [{ id: "d1", title: "Letter", kind: "text", origin: "draft", sourcePath: null, updatedAt: letter.updatedAt, unsaved: true }] }),
  session("s2", "Quarterly budget", 4, { running: true }),
  session("s3", "Snow removal", 1, { pinned: true }),
];

/** Enough of them for the list to be searched. */
const many = [...sessions, ...Array.from({ length: 6 }, (_, i) => session(`m${i}`, `Memo ${i}`, 1))];

let emit: (event: GatewayEvent) => void;
let link: (state: "on" | "off") => void;
let fake: Record<string, ReturnType<typeof vi.fn>>;
let remembered: MemoryLine[] = [];
const kept = (n: number): MemoryLine[] => Array.from({ length: n }, (_, i) => ({ id: `k${i}`, text: `Fact ${i}`, createdAt: "2026-01-05T10:00:00Z", byItself: true, isNew: true }));

async function open(change: Partial<AppState> = {}, settings: Partial<Settings> = {}) {
  const app: AppState = {
    version: "1", settings: { ...DEFAULT_SETTINGS, onboarded: true, ...settings }, sessions, connectors: [], plugins: [], devices: [], grants: [grant],
    examples: [{ id: "budget", title: { en: "Review a budget", fr: "Analyser un budget" }, prompt: { en: "Check the totals", fr: "Vérifiez les totaux" }, shortcut: "excel" }],
    model, me: { deviceId: "me", kind: "desktop", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } },
    host: { nativePicker: true, pdf: true, reveal: true }, ...change,
  };
  let held = app.settings;
  const detail = (id: string): SessionDetail => ({ ...session(id, "", 5), messages: [], changeSets: [], approvals: [] });
  fake = {
    state: vi.fn(async () => app),
    events: vi.fn((onEvent, onLink) => { emit = onEvent; link = onLink; onLink("on"); return () => undefined; }),
    sessions: vi.fn(async (q: string) => app.sessions.filter((s) => s.title.toLowerCase().includes(q.toLowerCase()))),
    createSession: vi.fn(async () => detail("s_new")),
    patchSession: vi.fn(async (id: string, values: object) => ({ ...sessions.find((s) => s.id === id)!, ...values })),
    deleteSession: vi.fn(async () => undefined),
    session: vi.fn(async (id: string) => detail(id)),
    openDoc: vi.fn(async () => letter),
    doc: vi.fn(async () => letter),
    send: vi.fn(async (sessionId: string) => {
      const message = { sessionId, text: "", createdAt: letter.createdAt, status: "done", steps: [], citations: [], attachments: [] };
      return { user: { ...message, id: "m1", role: "user" }, assistant: { ...message, id: "m2", role: "assistant" } };
    }),
    pick: vi.fn(async () => ({ grants: [grant], picked: ["/Users/ana/a.docx"] })),
    grantPath: vi.fn(async (path: string) => ({ ...grant, id: "g2", path, kind: "file" })),
    revokeGrant: vi.fn(async () => undefined),
    patchSettings: vi.fn(async (values: Partial<Settings>) => (held = { ...held, ...values })),
    prepareModel: vi.fn(async () => undefined),
    cancelModel: vi.fn(async () => ({ ...model, ready: false })),
    memory: vi.fn(async () => remembered),
    memoryReview: vi.fn(async () => ({ id: "rv1", at: "2026-01-05T10:00:00Z", added: remembered.length, replaced: 0, merged: 0, full: false })),
    undoMemoryReview: vi.fn(async () => []),
    seenMemory: vi.fn(async () => undefined),
  };
  await startStore(fake as unknown as CocoonClient);
  render(<Home />);
}

const names = () => screen.getAllByTestId("conversation").map((one) => within(one).getByRole("link").textContent);
const press = (name: string | RegExp, role = "button") => fireEvent.click(screen.getByRole(role, { name }));

vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.location.hash = "";
});
afterEach(cleanup);

describe("Home", () => {
  it("puts pinned conversations first, then the latest, and says which one works", async () => {
    await open();
    expect(names()).toEqual(["Snow removal", "Quarterly budget", "Library notice"]);
    expect(screen.getAllByTestId("conversation")[1].textContent).toContain("Working");
  });

  it("goes to the conversation once the words are sent", async () => {
    await open();
    press("send words");
    expect(window.location.hash).toBe("#/s/s_sent");
  });

  it("starts a spreadsheet from the menu of new documents", async () => {
    await open();
    press("Spreadsheet");
    await waitFor(() => expect(window.location.hash).toBe("#/s/s_new"));
    expect(fake.openDoc).toHaveBeenCalledWith("s_new", { kind: "sheet" });
  });

  it("opens a file with the picker of the window, and makes nothing when it is closed", async () => {
    await open();
    fake.pick.mockResolvedValueOnce({ grants: [grant], picked: [] });
    press("Open a file");
    await waitFor(() => expect(screen.getByRole("button", { name: "Open a file" }).getAttribute("aria-busy")).toBeNull());
    expect(fake.createSession).not.toHaveBeenCalled();
    press("Open a file");
    await waitFor(() => expect(fake.openDoc).toHaveBeenCalledWith("s_new", { path: "/Users/ana/a.docx" }));
  });

  it("takes along what was written before the file was opened", async () => {
    await open();
    changeDraft("new", () => ({ text: "Shorten it" }));
    press("Open a file");
    await waitFor(() => expect(window.location.hash).toBe("#/s/s_new"));
    expect(readDraft("s_new").text).toBe("Shorten it");
    expect(readDraft("new").text).toBe("");
  });

  it("gives the name of its document to one that has none", async () => {
    const docs = [{ id: "d1", title: "Letter to Paul", kind: "text" as const, origin: "draft" as const, sourcePath: null, updatedAt: letter.updatedAt, unsaved: true }];
    await open({ sessions: [session("s9", "Nouvelle conversation", 2, { docs })] });
    expect(names()).toEqual(["Letter to Paul"]);
    // It is found by the name one reads.
    act(() => void runCommand("search"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "paul lett" } });
    await waitFor(() => expect(fake.sessions).toHaveBeenCalled());
    await waitFor(() => expect(names()).toEqual(["Letter to Paul"]));
  });

  it("tells two like requests apart by their documents", async () => {
    const about = (id: string, title: string) => session(id, "Make it shorter", 1, { docs: [{ id: `d-${id}`, title, kind: "text", origin: "draft", sourcePath: null, updatedAt: letter.updatedAt, unsaved: true }] });
    await open({ sessions: [about("s7", "Letter to Paul"), about("s8", "Snow notice")] });
    expect(screen.getAllByTestId("conversation").map((row) => within(row).getByRole("link", { name: "Make it shorter" }).getAttribute("aria-describedby") !== null)).toEqual([true, true]);
    screen.getByText("Snow notice");
  });

  it("leaves no empty conversation behind a file that could not open", async () => {
    await open();
    fake.openDoc.mockRejectedValueOnce(new ClientError("unsupported", { en: "No", fr: "Non" }));
    press("Open a file");
    await waitFor(() => expect(fake.deleteSession).toHaveBeenCalledWith("s_new"));
    expect(window.location.hash).toBe("");
  });

  it("searches, says when nothing matches, and comes back", async () => {
    await open({ sessions: many });
    expect(names()).toHaveLength(8);
    expect(screen.queryByRole("searchbox")).toBeNull();
    act(() => void runCommand("search"));
    const field = screen.getByRole("searchbox");
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: "budget" } });
    await waitFor(() => expect(names()).toEqual(["Quarterly budget"]));
    fireEvent.change(field, { target: { value: "zebra" } });
    await screen.findByText(/zebra/);
    // Escape empties the field, then puts it away.
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(names()).toHaveLength(8));
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("says a search that failed, and tries again", async () => {
    await open({ sessions: many });
    fake.sessions.mockRejectedValueOnce(new ClientError("offline", { en: "No", fr: "Non" }));
    act(() => void runCommand("search"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "budget" } });
    await screen.findByText("Could not search");
    press("Try again");
    await waitFor(() => expect(names()).toEqual(["Quarterly budget"]));
  });

  it("renames in place, pins, and keeps the old name on Escape", async () => {
    await open();
    const choose = async (item: string) => {
      press(/Library notice/);
      fireEvent.click(await screen.findByRole("menuitem", { name: item }));
    };
    await choose("Rename");
    fireEvent.change(await screen.findByRole("textbox", { name: "Name" }), { target: { value: "Other" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Name" }), { key: "Escape" });
    expect(fake.patchSession).not.toHaveBeenCalled();
    await choose("Rename");
    fireEvent.change(await screen.findByRole("textbox", { name: "Name" }), { target: { value: "Library letter" } });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Name" }), { key: "Enter" });
    expect(fake.patchSession).toHaveBeenCalledTimes(1);
    expect(fake.patchSession).toHaveBeenCalledWith("s1", { title: "Library letter" });
    await waitFor(() => expect(names()).toContain("Library letter"));
  });

  it("asks before it deletes", async () => {
    await open();
    press(/Quarterly budget/);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const ask = await screen.findByRole("alertdialog", { name: /Delete “Quarterly budget”.* Saved files stay/ });
    // Its row is the one that is marked, and the keyboard is on the question, not on one of its words.
    expect(document.querySelector(".hm-leaving")!.textContent).toContain("Quarterly budget");
    await waitFor(() => expect(document.activeElement).toBe(ask));
    fireEvent.click(within(ask).getByRole("button", { name: /Hold to delete/ }));
    expect(fake.deleteSession).not.toHaveBeenCalled();
    fireEvent.keyDown(ask, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.querySelector(".hm-leaving")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Quarterly budget/ }));
  });

  it("shows the examples to someone who has nothing yet, and plays one", async () => {
    await open({ sessions: [] });
    press("Review a budget");
    await waitFor(() => expect(fake.send).toHaveBeenCalledWith("s_new", { text: "Check the totals", shortcut: "excel", docId: "d1" }));
    expect(window.location.hash).toBe("#/s/s_new");
  });

  it("closes what needs Cocoon while the link is lost", async () => {
    await open();
    act(() => link("off"));
    press("Open a file");
    press("Spreadsheet");
    expect(fake.createSession).not.toHaveBeenCalled();
  });

  it("says the size of the assistant and its real progress", async () => {
    await open({ model: { ...model, ready: false } });
    expect(screen.getByTestId("model-missing").textContent).toMatch(/\d GB/);
    press("Install");
    expect(fake.prepareModel).toHaveBeenCalled();
    act(() => emit({
      type: "model", status: { ...model, ready: false },
      progress: { operation: "install", phase: "downloading", bytesDownloaded: 7e8, totalBytes: 2.8e9, percent: 25, messageEn: "", messageFr: "" },
    }));
    expect(screen.getByTestId("model-progress").textContent).toMatch(/0\.7.*2\.8/);
    act(() => emit({ type: "model", status: model, progress: null }));
    expect(screen.queryByTestId("model-progress")).toBeNull();
  });

  it("offers no download when the memory is too small for any answer", async () => {
    await open({ model: { ...model, ready: false, totalRamGb: 7.7 } });
    expect(screen.getByTestId("model-missing").textContent).toMatch(/needs 16 GB of memory.*has 8 GB/);
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    cleanup();
    // One sold with 16 GB says a little less.
    await open({ model: { ...model, ready: false, totalRamGb: 15.3 } });
    expect(screen.getByTestId("model-missing").textContent).not.toMatch(/memory/);
    cleanup();
    await open({ model: { ...model, ready: false, totalRamGb: 7.7 } }, { onboarded: false });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Cocoon cannot run on this computer");
    expect(screen.getByTestId("onboarding").textContent).toMatch(/needs 16 GB of memory\. This computer has 8 GB\. Nothing was downloaded\./);
    expect(screen.queryByRole("button", { name: "Install and start" })).toBeNull();
    press("Look around");
    await waitFor(() => expect(screen.queryByTestId("onboarding")).toBeNull());
    expect(fake.prepareModel).not.toHaveBeenCalled();
  });

  it("offers no download on a Mac with Intel, however much memory it has", async () => {
    await open({ model: { ...model, ready: false, otherChip: true, totalRamGb: 64 } });
    expect(screen.getByTestId("model-missing").textContent).toContain("Cocoon needs a Mac with an Apple chip.");
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    cleanup();
    await open({ model: { ...model, ready: false, otherChip: true, totalRamGb: 64 } }, { onboarded: false });
    expect(screen.getByTestId("onboarding").textContent).toMatch(/cannot run on this computer.*Cocoon needs a Mac with an Apple chip\. Nothing was downloaded\./);
    expect(screen.queryByRole("button", { name: "Install and start" })).toBeNull();
  });

  it("says before the download that answers are slow, only where they are", async () => {
    const line = /slow on this computer/;
    for (const onboarded of [false, true]) {
      await open({ model: { ...model, ready: false, slow: true } }, { onboarded });
      expect(screen.getByText(line)).toBeTruthy();
      cleanup();
      await open({ model: { ...model, ready: false } }, { onboarded });
      expect(screen.queryByText(line)).toBeNull();
      cleanup();
    }
  });

  it("offers no download when it is Cocoon itself that misses a part", async () => {
    await open({ model: { ...model, ready: false, installedModelPresent: true, runtimePresent: false } });
    expect(screen.getByTestId("model-missing").textContent).toContain("Run its installer again");
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    cleanup();
    await open({ model: { ...model, ready: false, installedModelPresent: true, runtimePresent: false } }, { onboarded: false });
    expect(screen.queryByRole("button", { name: "Install and start" })).toBeNull();
  });

  it("does not download what the disk cannot hold", async () => {
    await open({ model: { ...model, ready: false, freeDiskGb: 1 } });
    press("Install");
    expect(fake.prepareModel).not.toHaveBeenCalled();
    expect(screen.getByTestId("model-missing").textContent).toContain("Free up some space");
  });

  it("tries when the room on the disk could not be read", async () => {
    await open({ model: { ...model, ready: false, freeDiskGb: 0 } });
    press("Install");
    expect(fake.prepareModel).toHaveBeenCalledTimes(1);
  });
});

describe("a download begun before", () => {
  it("counts only what is still to come", async () => {
    const size = MODEL_TIERS[model.recommendedTier].modelSizeBytes;
    const begun = { ...model, ready: false, freeDiskGb: 1, keptBytes: size - 0.5e9 };
    await open({ model: begun });
    expect(screen.getByTestId("model-missing").textContent).toContain("0.5 GB left to download");
    press("Install");
    expect(fake.prepareModel).toHaveBeenCalledTimes(1);
  });
});

describe("Onboarding", () => {
  it("is one screen: the language changes at once, then home", async () => {
    await open({}, { onboarded: false });
    fireEvent.click(screen.getByRole("radio", { name: "Français" }));
    await screen.findByText("Bienvenue dans Cocoon");
    press("Commencer");
    await waitFor(() => expect(fake.patchSettings).toHaveBeenCalledWith({ onboarded: true }));
    expect(screen.queryByTestId("onboarding")).toBeNull();
    expect(fake.prepareModel).not.toHaveBeenCalled();
  });

  it("speaks the language of the computer, until another is chosen", async () => {
    const language = vi.spyOn(navigator, "language", "get").mockReturnValue("fr-CA");
    await open({}, { onboarded: false });
    await screen.findByText("Bienvenue dans Cocoon");
    fireEvent.click(screen.getByRole("radio", { name: "English" }));
    await screen.findByText("Welcome to Cocoon");
    // The page comes back, as after a refused save: what was chosen stays.
    cleanup();
    fake.patchSettings.mockClear();
    await open({}, { onboarded: false });
    await screen.findByText("Welcome to Cocoon");
    expect(fake.patchSettings).not.toHaveBeenCalled();
    language.mockRestore();
  });

  it("downloads the missing assistant when asked, or later", async () => {
    await open({ model: { ...model, ready: false } }, { onboarded: false });
    press("Install and start");
    expect(fake.prepareModel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId("onboarding")).toBeNull());
    cleanup();
    await open({ model: { ...model, ready: false } }, { onboarded: false });
    press("Later");
    await waitFor(() => expect(screen.queryByTestId("onboarding")).toBeNull());
    expect(fake.prepareModel).not.toHaveBeenCalled();
  });

  it("does not offer a download the disk cannot hold", async () => {
    await open({ model: { ...model, ready: false, freeDiskGb: 1 } }, { onboarded: false });
    expect(screen.queryByRole("button", { name: "Install and start" })).toBeNull();
  });

  it("without the assistant, an example opens with its words waiting", async () => {
    await open({ sessions: [], model: { ...model, ready: false } });
    press("Review a budget");
    await waitFor(() => expect(window.location.hash).toBe("#/s/s_new"));
    expect(fake.send).not.toHaveBeenCalled();
    expect(readDraft("s_new").text).toBe("Check the totals");
  });

  it.each([
    ["the daily update off", {}, {}],
    ["the memory off", { memoryDaily: true, useMemory: false }, {}],
    ["a phone", { memoryDaily: true }, { me: { deviceId: "p", kind: "phone", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } } }],
  ] as const)("fetches and says nothing of new lines with %s", async (_, settings, change) => {
    remembered = kept(2);
    await open(change, settings);
    expect(fake.memory).not.toHaveBeenCalled();
    expect(screen.queryByText("2 new facts in your memory")).toBeNull();
  });

  it("counts the new lines, and holds them out of the page until « Show »", async () => {
    remembered = [...kept(2), { id: "a", text: "Asked for", createdAt: "2026-01-01T10:00:00Z" }];
    await open({}, { memoryDaily: true });
    await screen.findByText("2 new facts in your memory");
    expect(document.body.innerHTML).not.toContain("Fact 0");
    expect(fake.seenMemory).not.toHaveBeenCalled();
    press("Show");
    screen.getByText("New in your memory");
    screen.getByText("Fact 1");
    expect(screen.queryByText("Asked for")).toBeNull();
    expect(fake.seenMemory).toHaveBeenCalledExactlyOnceWith(["k0", "k1"]);
    expect(document.activeElement?.className).toBe("hm-new");
    press("See all");
    expect(window.location.hash).toBe("#/settings/memory");
  });

  it("shows five lines and tells only those as seen, then takes the review back", async () => {
    remembered = kept(7);
    await open({}, { memoryDaily: true });
    await screen.findByText("7 new facts in your memory");
    press("Show");
    screen.getByText("and 2 more");
    expect(screen.queryByText("Fact 5")).toBeNull();
    expect(fake.seenMemory).toHaveBeenCalledExactlyOnceWith(["k0", "k1", "k2", "k3", "k4"]);
    press("Undo");
    await waitFor(() => expect(screen.queryByText("New in your memory")).toBeNull());
    expect(fake.undoMemoryReview).toHaveBeenCalledExactlyOnceWith("rv1");
  });

  it("goes on showing what an earlier review brought when the last one is taken back", async () => {
    remembered = kept(3);
    await open({}, { memoryDaily: true });
    await screen.findByText("3 new facts in your memory");
    press("Show");
    fake.undoMemoryReview.mockResolvedValueOnce(kept(1).map(({ isNew: _, ...line }) => line));
    fake.memoryReview.mockResolvedValueOnce({ id: "rv0", at: "2026-01-04T10:00:00Z", added: 1, replaced: 0, merged: 0, full: false });
    press("Undo");
    await waitFor(() => expect(screen.queryByText("Fact 1")).toBeNull());
    screen.getByText("Fact 0");
    await waitFor(() => expect(screen.getByRole("button", { name: "Undo" }).getAttribute("aria-busy")).not.toBe("true"));
    press("Undo");
    await waitFor(() => expect(screen.queryByText("New in your memory")).toBeNull());
    expect(fake.undoMemoryReview).toHaveBeenLastCalledWith("rv0");
  });

  it("says one new line in French", async () => {
    remembered = kept(1);
    await open({}, { memoryDaily: true, locale: "fr" });
    await screen.findByText("1 nouveau fait dans votre mémoire");
  });
});
