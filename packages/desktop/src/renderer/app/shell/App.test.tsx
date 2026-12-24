import { act, cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionDetail } from "@cocoon/shared";
import { fixtures, type Fixtures } from "../../client/mock/state.js";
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
  it("shows the route, says it in the title and marks it in the bar", async () => {
    await show("#/devices");
    await screen.findByText("The devices");
    expect(document.title).toBe("Devices – Cocoon");
    expect(screen.getByRole("link", { name: "Devices" }).getAttribute("aria-current")).toBe("page");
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
    expect(screen.getByRole("link", { name: "Appareils" })).toBeTruthy();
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
    expect((await screen.findByLabelText("Message")).dataset.place).toBe("beside");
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
    await screen.findByText("Could not open this conversation");
  });

  it("changes its width with the keyboard, within its limits", async () => {
    made.app.settings = { ...made.app.settings, chatWidth: 0.36 };
    await show(`#/s/${withWork.id}`);
    const handle = await screen.findByRole("separator", { name: "Width of the conversation" });
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(patchSettings.mock.lastCall![0].chatWidth).toBeCloseTo(0.38);
    fireEvent.keyDown(handle, { key: "End" });
    await waitFor(() => expect(patchSettings.mock.lastCall![0].chatWidth).toBe(0.6));
    fireEvent.keyDown(handle, { key: "Home" });
    await waitFor(() => expect(patchSettings.mock.lastCall![0].chatWidth).toBe(0.25));
    fireEvent.doubleClick(handle);
    await waitFor(() => expect(patchSettings.mock.lastCall![0].chatWidth).toBe(0.36));
  });

  it("is put away and brought back, and the focus goes with it", async () => {
    await show(`#/s/${withWork.id}`);
    const field = await screen.findByLabelText("Message");
    field.focus();
    act(() => void runCommand("focusChat"));
    const opener = await screen.findByRole("button", { name: "Show conversation" });
    await waitFor(() => expect(document.activeElement).toBe(opener));
    fireEvent.click(opener);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Message")));
  });

  it("shows one side at a time on a phone, and marks the hidden one when it moves", async () => {
    narrow = true;
    await show(`#/s/${withWork.id}`);
    const work = await screen.findByRole("button", { name: /^Work/ });
    expect(screen.getByRole("button", { name: "Conversation" }).getAttribute("aria-pressed")).toBe("true");
    await act(async () => void (await client().doc(withWork.activeDocId!)));
    const { docs } = stateCell.get();
    const doc = docs[withWork.activeDocId!];
    act(() => stateCell.set({ ...stateCell.get(), docs: { ...docs, [doc.id]: { ...doc, revision: doc.revision + 1 } } }));
    expect(work.textContent).toBe("Worknew");
    fireEvent.click(work);
    expect(work.textContent).toBe("Work");
    // Still there under the work, with its draft.
    expect(document.querySelector("textarea")).toBeTruthy();
  });

  it("opens a file dropped on it", async () => {
    await show(`#/s/${withWork.id}`);
    await screen.findByText("In the work");
    const file = new File(["x"], "a.docx");
    fireEvent.drop(document.body, { dataTransfer: { types: ["Files"], files: [file], items: [] } });
    await waitFor(() => expect(openDoc).toHaveBeenCalledWith(withWork.id, { uploadId: "u1" }));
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
