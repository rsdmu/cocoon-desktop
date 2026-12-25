import { act, cleanup, createEvent, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionDetail } from "@cocoon/shared";
import { fixtures, type Fixtures } from "../../client/mock/state.js";
import { reduce } from "../../client/reduce.js";
import { stateCell } from "../../client/state.js";
import { client, startStore } from "../../client/store.js";
import { ClientError, type CocoonClient } from "../../client/types.js";
import { App } from "./App.js";
import { answerCommands, pressed, runCommand } from "./commands.js";

vi.mock("../home/Home.js", () => ({ Home: () => <h1>The home</h1> }));
vi.mock("../connectors/Connectors.js", () => ({ ConnectorsPage: () => { throw new Error("broken"); } }));
vi.mock("../devices/Devices.js", () => ({ DevicesPage: () => <h1>The devices</h1>, DeviceRequests: () => null }));
vi.mock("../canvas/Canvas.js", () => ({ Canvas: () => <button type="button">In the work</button> }));
vi.mock("../chat/Chat.js", () => ({ Chat: ({ place }: { place: string }) => <textarea aria-label="Message" data-place={place} /> }));

// The areas are read when first shown: slow on a busy machine.
configure({ asyncUtilTimeout: 4000 });

let narrow = false;
let made: Fixtures;
let withWork: SessionDetail;
let bare: SessionDetail;
const patchSettings = vi.fn();
const openDoc = vi.fn();
const upload = vi.fn();
const deleteSession = vi.fn();

function fakeClient(): CocoonClient {
  const client: Partial<CocoonClient> = {
    state: async () => made.app,
    events: (_onEvent, onLink) => { onLink("on"); return () => undefined; },
    session: async (id) => {
      const found = [withWork, bare].find((one) => one.id === id);
      if (!found) throw new ClientError("not_found", { en: "Gone", fr: "Disparue" });
      return found;
    },
    doc: async (id) => made.docs.find((doc) => doc.id === id)!,
    createSession: async () => bare,
    deleteSession: deleteSession.mockResolvedValue(undefined),
    patchSettings: patchSettings.mockImplementation(async (values) => ({ ...made.app.settings, ...values })),
    upload: upload.mockResolvedValue({ uploadId: "u1", name: "a.docx", size: 1 }),
    openDoc: openDoc.mockImplementation(async () => made.docs[0]),
  };
  return client as CocoonClient;
}

async function show(hash: string) {
  window.location.hash = hash;
  await startStore(fakeClient());
  return render(<App />);
}

beforeEach(() => {
  narrow = false;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: narrow && /max-width/.test(query), media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
  }));
  vi.stubGlobal("innerWidth", 1440);
  made = fixtures("en", "full");
  made.app.devices = made.app.devices.filter((one) => one.status !== "waiting");
  withWork = made.details.find((one) => one.docs.length > 0)!;
  bare = { ...withWork, id: "s_bare", title: "Bare", docs: [], activeDocId: null, messages: [], changeSets: [], approvals: [] };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  document.documentElement.className = "";
});

describe("the pages", () => {
  it("shows the route, says it in the title, and leaves two icons in the bar", async () => {
    await show("#/devices");
    await screen.findByText("The devices");
    expect(document.title).toBe("Devices – Cocoon");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.getByRole("button", { name: "Settings" })).toBeTruthy();
  });

  it("says wherever one is that the assistant is ready, once", async () => {
    made.app.model = { ...made.app.model, ready: false };
    await show("#/devices");
    expect(screen.queryByText("The assistant is ready")).toBeNull();
    const ready = (value: boolean) => act(() => stateCell.set(reduce(stateCell.get(), { type: "model", status: { ...made.app.model, ready: value }, progress: null })));
    ready(true);
    ready(true);
    expect(await screen.findAllByText("The assistant is ready")).toHaveLength(1);
  });

  it("does not say « not installed » where the assistant cannot run", async () => {
    made.app.model = { ...made.app.model, ready: false, totalRamGb: 3.8 };
    await show("#/devices");
    expect(screen.getByRole("link", { name: "The assistant cannot run here" })).toBeTruthy();
    expect(screen.queryByText(/not installed/i)).toBeNull();
  });

  it("keeps the failure of one area in it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await show("#/connections");
    await screen.findByText("Could not open this part");
    act(() => { window.location.hash = "#/"; });
    await screen.findByText("The home");
  });

  it("puts language, theme and size of text on the page", async () => {
    made.app.settings = { ...made.app.settings, locale: "fr", theme: "dark", textSize: "large" };
    await show("#/");
    await screen.findByText("The home");
    const root = document.documentElement;
    expect([root.lang, root.classList.contains("dark"), root.classList.contains("ct-text-large")]).toEqual(["fr", true, true]);
    expect(screen.getByRole("button", { name: "Réglages" })).toBeTruthy();
  });
});

describe("a conversation", () => {
  it("is alone without work, and beside it with some", async () => {
    const { unmount } = await show("#/s/s_bare");
    expect((await screen.findByLabelText("Message")).dataset.place).toBe("alone");
    expect(screen.queryByText("In the work")).toBeNull();
    unmount();
    await show(`#/s/${withWork.id}`);
    await screen.findByText("In the work");
    expect((await screen.findByLabelText("Message")).dataset.place).toBe("foot");
  });

  it("keeps the words being written when the first work appears", async () => {
    await show("#/s/s_bare");
    const field = (await screen.findByLabelText("Message")) as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: "half a sentence" } });
    const { details } = stateCell.get();
    act(() => stateCell.set({ ...stateCell.get(), details: { ...details, s_bare: { ...bare, docs: withWork.docs, activeDocId: withWork.activeDocId } } }));
    await screen.findByText("In the work");
    expect(screen.getByLabelText("Message")).toBe(field);
    expect(field.value).toBe("half a sentence");
  });

  it("says when it is gone", async () => {
    await show("#/s/s_nowhere");
    await screen.findByText("Could not open it");
  });

  it("goes from the document to the request and back with one key", async () => {
    await show(`#/s/${withWork.id}`);
    await screen.findByText("In the work");
    act(() => void runCommand("focusChat"));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Message")));
    act(() => void runCommand("focusChat"));
    await waitFor(() => expect(screen.getByRole("main").contains(document.activeElement)).toBe(true));
  });

  it("shows document and request together on a phone too", async () => {
    narrow = true;
    await show(`#/s/${withWork.id}`);
    await screen.findByText("In the work");
    expect(await screen.findByLabelText("Message")).toBeTruthy();
    expect(document.querySelector("[inert]")).toBeNull();
  });

  it("opens a file dropped on it", async () => {
    await show(`#/s/${withWork.id}`);
    await screen.findByText("In the work");
    const file = new File(["x"], "a.docx");
    fireEvent.drop(document.body, { dataTransfer: { types: ["Files"], files: [file], items: [] } });
    await waitFor(() => expect(openDoc).toHaveBeenCalledWith(withWork.id, { uploadId: "u1" }));
  });

  const dropOn = (page: string) => show(page).then(() => {
    const event = createEvent.drop(document.body, { dataTransfer: { types: ["Files"], files: [new File(["x"], "a.docx")], items: [] } });
    fireEvent(document.body, event);
    return event;
  });

  it("opens in a new conversation a file dropped on home", async () => {
    await dropOn("#/");
    await waitFor(() => expect(window.location.hash).toBe("#/s/s_bare"));
    expect(openDoc).toHaveBeenCalledWith("s_bare", { uploadId: "u1" });
    expect(deleteSession).not.toHaveBeenCalled();
  });

  it("leaves no empty conversation behind a file that cannot open", async () => {
    upload.mockRejectedValueOnce(new ClientError("not_allowed", { en: "Not a document", fr: "Pas un document" }));
    await dropOn("#/");
    await screen.findByText("Not a document");
    await waitFor(() => expect(deleteSession).toHaveBeenCalledWith("s_bare"));
    expect(window.location.hash).toBe("#/");
  });

  it("opens nothing from the other pages, and does not leave them", async () => {
    const event = await dropOn("#/settings");
    expect(event.defaultPrevented).toBe(true);
    expect(upload).not.toHaveBeenCalled();
  });
});

describe("the keys", () => {
  it("opens the list with « ? », but not from a field", async () => {
    await show("#/s/s_bare");
    fireEvent.keyDown(await screen.findByLabelText("Message"), { key: "?", shiftKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    await screen.findByRole("dialog", { name: "Shortcuts" });
  });

  it("leaves to the browser what nobody answers, except saving the page", () => {
    const keys = { save: "Control+S", undo: "Control+Z" };
    const press = (key: string) => {
      const event = new KeyboardEvent("keydown", { key, ctrlKey: true, cancelable: true });
      pressed(event, keys);
      return event.defaultPrevented;
    };
    expect(press("z")).toBe(false);
    expect(press("s")).toBe(true);
    const stop = answerCommands((command) => command === "undo");
    expect(press("z")).toBe(true);
    const over = document.body.appendChild(document.createElement("div"));
    over.setAttribute("role", "alertdialog");
    over.setAttribute("aria-modal", "false");
    expect(press("z"), "an approval that waits in the conversation").toBe(true);
    over.setAttribute("aria-modal", "true");
    expect(press("z"), "a dialog over the page").toBe(false);
    over.remove();
    stop();
  });
});

describe("a phone that waits", () => {
  it("shows its four digits and nothing else", async () => {
    const me = { ...made.app.devices[0], id: "dev_me", kind: "phone" as const, status: "waiting" as const, code: "4071" };
    made.app.devices = [me];
    made.app.me = { deviceId: me.id, kind: "phone", scope: { sessionId: null, docId: null, canEdit: false, canApprove: false } };
    await show("#/");
    expect(screen.getByText("Allow this phone on your computer")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Code: 4 0 7 1" })).toBeTruthy();
    expect(screen.queryByText("The home")).toBeNull();
  });
});
