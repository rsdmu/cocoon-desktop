import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppState, type GatewayEvent, type SessionDetail } from "@cocoon/shared";
import { ClientError, setSelection, startStore } from "../../client/store.js";
import type { CocoonClient } from "../../client/types.js";
import { tell } from "../areas.js";
import { Composer } from "./Composer.js";
import { clearDraft } from "./composer/drafts.js";

vi.mock("../connectors/Connectors.js", () => ({
  ConnectorPicker: ({ onPick, onClose }: { onPick: (a: unknown) => void; onClose: () => void }) => (
    <button onClick={() => { onPick({ kind: "connector", connectorId: "google_workspace", name: "A mail", itemId: "1" }); onClose(); }}>take</button>
  ),
}));

const at = "2026-01-01T00:00:00.000Z";
const words = (en: string) => ({ en, fr: en });
const session = (id: string, more: Partial<SessionDetail> = {}): SessionDetail => ({
  id, title: "", createdAt: at, updatedAt: at, origin: "browser", pinned: false, running: false, activeDocId: null, docs: [],
  messages: [], changeSets: [], approvals: [], ...more,
});
const message = (sessionId: string, role: "user" | "assistant", status: "streaming" | "done" = "done") => ({
  id: `${role}1`, sessionId, role, text: "", createdAt: at, status, steps: [], citations: [], attachments: [],
});
const doc = { id: "d1", title: "Lease", kind: "text" as const, origin: "draft" as const, sourcePath: null, updatedAt: at, unsaved: false };

const app = (more: Partial<AppState> = {}): AppState => ({
  version: "1", settings: DEFAULT_SETTINGS, sessions: [], devices: [], examples: [],
  connectors: [
    { id: "google_workspace", name: "Google", description: words(""), state: "on", readOnly: true, capabilities: [], hosts: [] },
    { id: "microsoft_365", name: "Microsoft", description: words(""), state: "off", readOnly: true, capabilities: [], hosts: [] },
  ],
  plugins: [{
    id: "p", enabled: true, source: "bundled", state: "ready", tools: [], settingsValues: {}, installedAt: at,
    manifest: {
      manifestVersion: 1, id: "p", name: words("Writing"), version: "1", description: words(""), author: "", license: "",
      permissions: { network: [], files: "none", externalActions: [] },
      commands: [{ id: "short", title: words("Shorten"), description: words(""), prompt: words("{{input}}"), appliesTo: ["text"] }],
    },
  }],
  grants: [{ id: "g", path: "/docs/Budget.xlsx", kind: "file", grantedAt: at, readOnly: true }],
  model: { ready: true } as AppState["model"],
  me: { deviceId: "x", kind: "browser", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } },
  host: { nativePicker: false, pdf: false, reveal: false },
  ...more,
});

const fake = {
  createSession: vi.fn(), send: vi.fn(), stop: vi.fn(), upload: vi.fn(), session: vi.fn(), doc: vi.fn(),
};
let emit: (event: GatewayEvent) => void;
let setLink: (link: "on" | "off") => void;

async function start(more: Partial<AppState> = {}) {
  const raw = {
    ...fake, warmModel: async () => undefined,
    state: async () => app(more),
    events: (onEvent: typeof emit, onLink: typeof setLink) => {
      emit = onEvent;
      setLink = onLink;
      onLink("on");
      return () => undefined;
    },
  };
  await startStore(raw as unknown as CocoonClient);
}

/** The conversation `s1`, as the store holds it once it is open. */
async function open(detail: Partial<SessionDetail> = {}) {
  const { actions } = await import("../../client/store.js");
  fake.session.mockResolvedValue(session("s1", detail));
  fake.doc.mockRejectedValue(new Error("none"));
  await actions.openSession("s1");
}

const field = () => screen.getByTestId<HTMLTextAreaElement>("composer-input");
const type = (value: string) => {
  field().focus();
  fireEvent.change(field(), { target: { value, selectionStart: value.length, selectionEnd: value.length } });
};
const press = (key: string, more = {}) => fireEvent.keyDown(field(), { key, ...more });

beforeEach(async () => {
  for (const one of Object.values(fake)) one.mockReset();
  fake.send.mockImplementation(async (id: string) => ({ user: message(id, "user"), assistant: message(id, "assistant") }));
  fake.createSession.mockImplementation(async () => session("s9"));
  clearDraft("new");
  clearDraft("s1");
  await start();
});
afterEach(cleanup);

describe("sending", () => {
  it("makes the conversation, sends, and only then empties the field", async () => {
    let answer: (value: unknown) => void = () => undefined;
    fake.send.mockImplementation(() => new Promise((done) => { answer = done; }));
    const onSent = vi.fn();
    render(<Composer sessionId={null} place="alone" onSent={onSent} />);
    type("  Write a letter ");
    press("Enter");
    await waitFor(() => expect(fake.send).toHaveBeenCalledWith("s9", { text: "Write a letter" }));
    expect(field().value).toBe("  Write a letter ");
    expect(field().readOnly).toBe(true);
    await act(async () => answer({ user: message("s9", "user"), assistant: message("s9", "assistant") }));
    expect(field().value).toBe("");
    expect(onSent).toHaveBeenCalledWith("s9");
  });

  it("says that the words were typed only when all of them were, since the field was empty", async () => {
    render(<Composer sessionId="s1" place="foot" />);
    const write = (value: string, inputType: string, data: string | null = null) => fireEvent.input(field(), { target: { value }, inputType, data });
    const sent = async () => {
      fake.send.mockClear();
      press("Enter");
      await waitFor(() => expect(fake.send).toHaveBeenCalled());
      await waitFor(() => expect(field().value).toBe(""));
      return (fake.send.mock.calls[0]![1] as { typed?: boolean }).typed ?? false;
    };
    const typed = () => { write("H", "insertText", "H"); write("Hi", "insertText", "i"); };
    typed();
    expect(await sent()).toBe(true);
    for (const inputType of ["insertFromPaste", "insertFromDrop", "insertReplacementText", "historyUndo", ""]) {
      typed();
      write("Hi you", inputType);
      write("Hi you!", "insertText", "!");
      expect(await sent(), inputType).toBe(false);
    }
    // A whole sentence at once is no key.
    write("The office closes at 4 on every day of the week", "insertText", "The office closes at 4 on every day of the week");
    expect(await sent()).toBe(false);
    // Emptied, it begins again; « Undo » brings the paste back.
    write("Pasted", "insertFromPaste");
    write("", "deleteContentBackward");
    typed();
    expect(await sent()).toBe(true);
    write("Pasted", "insertFromPaste");
    write("", "deleteContentBackward");
    write("Pasted", "historyUndo");
    write("Pasted!", "insertText", "!");
    expect(await sent()).toBe(false);
    // Words that another part of the window puts there.
    act(() => tell("compose", { text: "Make it shorter" }));
    write("Make it shorter!", "insertText", "!");
    expect(await sent()).toBe(false);
  });

  it("offers no installation where the assistant cannot run", async () => {
    await start({ model: { ready: false, totalRamGb: 3.8 } as AppState["model"] });
    render(<Composer sessionId={null} place="alone" />);
    type("Write a letter");
    expect(screen.getByText("The assistant cannot run: Cocoon needs 16 GB of memory.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Install" })).toBeNull();
    cleanup();
    await start({ model: { ready: false, totalRamGb: 64, otherChip: true } as AppState["model"] });
    render(<Composer sessionId={null} place="alone" />);
    type("Write a letter");
    expect(screen.getByText("The assistant cannot run: Cocoon needs a Mac with an Apple chip.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Install" })).toBeNull();
  });

  it("keeps the words after a refusal, says why, and uses the same conversation again", async () => {
    fake.send.mockRejectedValueOnce(new ClientError("busy", words("Cocoon is busy.")));
    render(<Composer sessionId={null} place="alone" onSent={() => undefined} />);
    type("Hello");
    press("Enter");
    expect((await screen.findByText("Cocoon is busy.")).getAttribute("role")).toBe("alert");
    expect(field().value).toBe("Hello");
    press("Enter");
    await waitFor(() => expect(field().value).toBe(""));
    expect(fake.createSession).toHaveBeenCalledTimes(1);
    expect(fake.send).toHaveBeenCalledTimes(2);
  });

  it("leaves Shift+Enter and a word being composed alone", () => {
    render(<Composer sessionId="s1" place="foot" />);
    type("Bonjour");
    expect(press("Enter", { shiftKey: true })).toBe(true);
    expect(press("Enter", { isComposing: true })).toBe(true);
    expect(press("Enter", { keyCode: 229 })).toBe(true);
    expect(fake.send).not.toHaveBeenCalled();
  });

  it("follows the shortcut of the settings", async () => {
    await start({ settings: { ...DEFAULT_SETTINGS, shortcuts: { ...DEFAULT_SETTINGS.shortcuts, send: "Mod+Enter" } } });
    render(<Composer sessionId="s1" place="foot" />);
    type("Bonjour");
    press("Enter");
    expect(fake.send).not.toHaveBeenCalled();
    press("Enter", { ctrlKey: true });
    await waitFor(() => expect(fake.send).toHaveBeenCalledTimes(1));
  });

  it("stops the answer that comes, and sends nothing meanwhile", async () => {
    await open({ running: true, messages: [message("s1", "assistant", "streaming")] });
    fake.stop.mockResolvedValue(message("s1", "assistant"));
    render(<Composer sessionId="s1" place="foot" />);
    type("More");
    press("Enter");
    expect(fake.send).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Stop the answer");
    fireEvent.click(screen.getByTestId("composer-stop"));
    await screen.findByTestId("composer-send");
    expect(fake.stop).toHaveBeenCalledWith("assistant1");
  });

  it("says why it cannot send: the link, the assistant, the length", async () => {
    render(<Composer sessionId="s1" place="foot" />);
    type("x".repeat(7990));
    expect(screen.getByText("7,990 of 8,000 characters")).toBeTruthy();
    type("x".repeat(240000));
    expect(screen.getByText("Too long by 232,000 characters.")).toBeTruthy();
    expect(screen.queryByText(/of 8,000/)).toBeNull();
    type("Hello");
    act(() => setLink("off"));
    press("Enter");
    expect(screen.getByRole("alert").textContent).toContain("Cocoon does not answer");
    act(() => { setLink("on"); emit({ type: "model", status: { ready: false } as AppState["model"], progress: null }); });
    expect(screen.getByRole("link", { name: "Install" }).getAttribute("href")).toBe("#/settings/model");
    expect(field().readOnly).toBe(false);
    expect(fake.send).not.toHaveBeenCalled();
  });
});

describe("what goes with the words", () => {
  it("attaches from « @ » with the keyboard alone", async () => {
    render(<Composer sessionId="s1" place="foot" />);
    type("Read @bud");
    const option = screen.getByRole("option", { name: /Budget\.xlsx/ });
    expect(field().getAttribute("aria-activedescendant")).toBe(option.id);
    press("Enter");
    expect(field().value).toBe("Read ");
    expect(screen.getByTestId("composer-item").textContent).toContain("Budget.xlsx");
    type("Read this");
    press("Enter");
    await waitFor(() => expect(fake.send).toHaveBeenCalledWith("s1", {
      text: "Read this", attachments: [{ kind: "file", path: "/docs/Budget.xlsx", name: "Budget.xlsx" }],
    }));
  });

  it("closes the list with Escape and leaves the words", () => {
    render(<Composer sessionId="s1" place="foot" />);
    type("Read @bud");
    press("Escape");
    expect(screen.queryByRole("option")).toBeNull();
    type("Read @budg");
    expect(screen.queryByRole("option")).toBeNull();
    expect(field().value).toBe("Read @budg");
  });

  it("opens a connected account, and leads to the one that is off", () => {
    render(<Composer sessionId="s1" place="foot" />);
    type("@google");
    press("Enter");
    fireEvent.click(screen.getByText("take"));
    expect(screen.getByTestId("composer-item").textContent).toContain("A mail");
    type("@micro");
    expect(screen.getByRole("option").textContent).toContain("Turn on");
    press("Enter");
    expect(window.location.hash).toBe("#/connections/microsoft_365");
  });

  it("puts a command in a chip; what is typed goes with it", async () => {
    await open({ activeDocId: "d1", docs: [doc] });
    render(<Composer sessionId="s1" place="foot" />);
    type("/sho");
    press("Enter");
    expect(field().value).toBe("");
    expect(screen.getByTestId("composer-command").textContent).toContain("Shorten");
    type("by half");
    press("Enter");
    await waitFor(() => expect(fake.send).toHaveBeenCalledWith("s1", { text: "by half", command: { pluginId: "p", commandId: "short" } }));
  });

  it("speaks of what is selected on the work, until it is removed", async () => {
    await open({ activeDocId: "d1", docs: [doc] });
    render(<Composer sessionId="s1" place="foot" />);
    act(() => setSelection({ docId: "other", text: "elsewhere" }));
    expect(screen.queryByTestId("composer-selection")).toBeNull();
    act(() => setSelection({ docId: "d1", blockIds: ["b"], text: "the second paragraph" }));
    const chip = screen.getByTestId("composer-selection");
    expect(chip.textContent).toContain("the second paragraph");
    fireEvent.click(chip.querySelector("button")!);
    expect(screen.queryByTestId("composer-selection")).toBeNull();
    act(() => setSelection({ docId: "d1", blockIds: ["c"], text: "the third" }));
    type("Shorter");
    press("Enter");
    await waitFor(() => expect(fake.send).toHaveBeenCalledWith("s1", {
      text: "Shorter", docId: "d1", selection: { docId: "d1", blockIds: ["c"], text: "the third" },
    }));
  });

  it("uploads what is chosen, says the failure by file, and tries it again", async () => {
    fake.upload.mockRejectedValueOnce(new ClientError("too_large", words("the file is too large."))).mockResolvedValue({ uploadId: "u", name: "a.pdf", size: 1 });
    render(<Composer sessionId="s1" place="foot" />);
    type("Read");
    fireEvent.change(screen.getByTestId("composer-files"), { target: { files: [new File(["x"], "a.pdf")] } });
    expect((await screen.findByRole("alert")).textContent).toBe("a.pdf: the file is too large.");
    press("Enter");
    expect(fake.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTitle("a.pdf"));
    await waitFor(() => expect(screen.queryByText(/too large/)).toBeNull());
    press("Enter");
    await waitFor(() => expect(fake.send).toHaveBeenCalledWith("s1", { text: "Read", attachments: [{ kind: "upload", uploadId: "u", name: "a.pdf" }] }));
  });

  it("sends many files three at a time, waits when others hold the places, and tells it once", async () => {
    const going: Array<{ name: string; done: () => void; busy: () => void }> = [];
    fake.upload.mockImplementation((file: File) => new Promise((done, refused) => going.push({
      name: file.name,
      done: () => done({ uploadId: file.name, name: file.name, size: 1 }),
      busy: () => refused(new ClientError("busy", words("Wait."))),
    })));
    render(<Composer sessionId="s1" place="alone" />);
    const files = ["1", "2", "3", "4", "5"].map((name) => new File(["x"], name));
    fireEvent.drop(field(), { dataTransfer: { types: ["Files"], files } });
    await waitFor(() => expect(going.map((one) => one.name)).toEqual(["1", "2", "3"]));
    // The fourth is taken away before its turn: it never leaves.
    fireEvent.click(within(screen.getAllByTestId("composer-item")[3]).getByRole("button", { name: /^Remove/ }));
    vi.useFakeTimers();
    await act(async () => { going[0].done(); going[1].busy(); await vi.advanceTimersByTimeAsync(2000); });
    vi.useRealTimers();
    await waitFor(() => expect(going.map((one) => one.name)).toEqual(["1", "2", "3", "5", "2"]));
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => going.slice(2).forEach((one) => one.done()));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("4 files attached"));
  });

  it("says one reason once, with the names of the files", async () => {
    fake.upload.mockRejectedValue(new ClientError("too_large", words("the file is too large.")));
    render(<Composer sessionId="s1" place="alone" />);
    fireEvent.drop(field(), { dataTransfer: { types: ["Files"], files: [new File(["x"], "a.pdf"), new File(["x"], "b.pdf")] } });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("a.pdf, b.pdf: the file is too large."));
  });

  it("takes a pasted image, and leaves pasted words to the field", async () => {
    fake.upload.mockImplementation(async (file: File) => ({ uploadId: "u", name: file.name, size: 1 }));
    render(<Composer sessionId="s1" place="foot" />);
    const image = new File(["x"], "image.png", { type: "image/png" });
    fireEvent.paste(field(), { clipboardData: { files: [image], getData: () => "words" } });
    expect(fake.upload).not.toHaveBeenCalled();
    fireEvent.paste(field(), { clipboardData: { files: [image], getData: () => "" } });
    await waitFor(() => expect(screen.getByTestId("composer-item").textContent).toContain("Pasted image 1.png"));
  });
});

describe("the draft", () => {
  it("comes back with its conversation, and takes words from elsewhere", () => {
    const first = render(<Composer sessionId="s1" place="foot" />);
    type("Not finished");
    first.unmount();
    const other = render(<Composer sessionId={null} place="alone" />);
    expect(field().value).toBe("");
    other.unmount();
    render(<Composer sessionId="s1" place="foot" />);
    expect(field().value).toBe("Not finished");
    act(() => tell("compose", { text: "Make it shorter" }));
    expect(field().value).toBe("Not finished\nMake it shorter");
    expect(document.activeElement).toBe(field());
  });
});
