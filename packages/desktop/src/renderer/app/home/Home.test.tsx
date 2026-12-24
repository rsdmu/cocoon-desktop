import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS, type AppState, type CanvasDoc, type FileGrant, type GatewayEvent, type ModelReadinessStatus, type SessionDetail,
  type SessionSummary, type Settings,
} from "@cocoon/shared";
import { startStore } from "../../client/store.js";
import { ClientError, type CocoonClient } from "../../client/types.js";
import { readDraft } from "../chat/composer/drafts.js";
import { Home } from "./Home.js";

vi.mock("../chat/Composer.js", () => ({
  Composer: ({ onSent }: { onSent: (id: string) => void }) => <button type="button" onClick={() => onSent("s_sent")}>send words</button>,
}));

const model: ModelReadinessStatus = {
  ready: true, recommendedTier: "small", recommendedVariantId: "v", activeTier: "small", activeVariantId: "v", activeQuantization: null,
  installedModelPresent: true, runtimePresent: true, canUpgradePrecision: false, upgradeTargetQuantization: null, canRollback: false,
  rollbackCount: 0, warningsEn: [], warningsFr: [], storageIsSsd: true, freeDiskGb: 100, totalRamGb: 8,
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
    fireEvent.click(screen.getByTestId("start-new"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Spreadsheet" }));
    await waitFor(() => expect(window.location.hash).toBe("#/s/s_new"));
    expect(fake.openDoc).toHaveBeenCalledWith("s_new", { kind: "sheet" });
  });

  it("opens a file with the picker of the window, and makes nothing when it is closed", async () => {
    await open();
    fake.pick.mockResolvedValueOnce({ grants: [grant], picked: [] });
    fireEvent.click(screen.getByTestId("open-file"));
    await waitFor(() => expect(screen.getByTestId("open-file").getAttribute("aria-busy")).toBeNull());
    expect(fake.createSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("open-file"));
    await waitFor(() => expect(fake.openDoc).toHaveBeenCalledWith("s_new", { path: "/Users/ana/a.docx" }));
  });

  it("leaves no empty conversation behind a file that could not open", async () => {
    await open();
    fake.openDoc.mockRejectedValueOnce(new ClientError("unsupported", { en: "No", fr: "Non" }));
    fireEvent.click(screen.getByTestId("open-file"));
    await waitFor(() => expect(fake.deleteSession).toHaveBeenCalledWith("s_new"));
    expect(window.location.hash).toBe("");
  });

  it("searches, says when nothing matches, and comes back", async () => {
    await open({ sessions: many });
    expect(names()).toHaveLength(8);
    const field = screen.getByRole("searchbox");
    fireEvent.change(field, { target: { value: "budget" } });
    await waitFor(() => expect(names()).toEqual(["Quarterly budget"]));
    fireEvent.change(field, { target: { value: "zebra" } });
    await screen.findByText(/zebra/);
    press("Clear search");
    await waitFor(() => expect(names()).toHaveLength(8));
  });

  it("says a search that failed, and tries again", async () => {
    await open({ sessions: many });
    fake.sessions.mockRejectedValueOnce(new ClientError("offline", { en: "No", fr: "Non" }));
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
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("“Quarterly budget”");
    const button = within(dialog).getByRole("button", { name: /Delete/ });
    fireEvent.click(button);
    expect(fake.deleteSession).not.toHaveBeenCalled();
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
    fireEvent.click(screen.getByTestId("open-file"));
    fireEvent.click(screen.getByTestId("start-new"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Spreadsheet" }));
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

  it("does not download what the disk cannot hold", async () => {
    await open({ model: { ...model, ready: false, freeDiskGb: 1 } });
    press("Install");
    expect(fake.prepareModel).not.toHaveBeenCalled();
    expect(screen.getByTestId("model-missing").textContent).toContain("Free up some space");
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
});
