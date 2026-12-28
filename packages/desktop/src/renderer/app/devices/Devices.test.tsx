import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppState, type Device, type GatewayEvent, type PairingOffer, type SessionSummary, type WordStatus } from "@cocoon/shared";
import { startStore } from "../../client/store.js";
import { ClientError, type CocoonClient } from "../../client/types.js";
import { DeviceRequests, DevicesPage, PairDialog } from "./Devices.js";
import { fingerprintPairs, qrPath } from "./format.js";
import { placeOf } from "./useWord.js";

// Queries by role are slow when the machine is busy.
vi.setConfig({ testTimeout: 30000 });

const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString();
const session: SessionSummary = {
  id: "s1", title: "Budget letter", createdAt: day(-1), updatedAt: day(-1), origin: "desktop", pinned: false, running: false, activeDocId: "d1",
  docs: [{ id: "d1", title: "Letter", kind: "text", origin: "draft", sourcePath: null, updatedAt: day(-1), unsaved: false }],
};
const word = (values: Partial<WordStatus> = {}): WordStatus => ({
  wordInstalled: true, addinInstalled: false, certificate: "missing", connected: false, manifestPath: null, platformSupported: true, ...values,
});
const phone = (values: Partial<Device> = {}): Device => ({
  id: "p1", kind: "phone", name: "Maya’s phone", status: "waiting", code: "4712",
  scope: { sessionId: "s1", docId: "d1", canEdit: true, canApprove: false },
  createdAt: day(0), lastSeenAt: day(0), expiresAt: day(1), ...values,
});
const offer = (values: Partial<PairingOffer> = {}): PairingOffer => ({
  url: "https://192.168.1.24:47612/#k=abc", qr: [[true, true], [false, true]], expiresAt: new Date(Date.now() + 120000).toISOString(),
  fingerprint: "sha256:3fa91c07e2b4", ...values,
});

let tell: (event: GatewayEvent) => void;
let fake: Record<string, ReturnType<typeof vi.fn>>;

async function start(values: Partial<AppState> = {}, acts: Partial<Record<keyof CocoonClient, unknown>> = {}) {
  const state = {
    version: "1", settings: { ...DEFAULT_SETTINGS, locale: "en" }, sessions: [session], connectors: [], plugins: [], devices: [], grants: [], examples: [],
    model: {}, me: { deviceId: "me", kind: "desktop", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } }, host: {}, ...values,
  };
  fake = {
    state: vi.fn(async () => state),
    events: vi.fn((onEvent: (event: GatewayEvent) => void) => {
      tell = (event) => act(() => onEvent(event));
      return () => undefined;
    }),
    word: vi.fn(async () => word()),
    pairPhone: vi.fn(async () => offer()),
    endPairing: vi.fn(async () => undefined),
    decideDevice: vi.fn(async (id: string, yes: boolean) => phone({ id, status: yes ? "connected" : "revoked" })),
    revokeDevice: vi.fn(async () => undefined),
    ...(acts as Record<string, ReturnType<typeof vi.fn>>),
  };
  await startStore(fake as unknown as CocoonClient);
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** The question ignores a key already on its way. */
let clock = 0;
const settle = async () => { clock += 550; };

// A slow machine must not arm it by itself: the time is that of the test.
beforeEach(() => vi.spyOn(performance, "now").mockImplementation(() => clock));
beforeEach(() => vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("format", () => {
  it("draws runs and pairs", () => {
    expect(qrPath([[true, true, false, true]])).toBe("M0 0h2v1h-2zM3 0h1v1h-1z");
    expect(fingerprintPairs("SHA256:3f:a9 1c")).toEqual(["3F", "A9", "1C"]);
  });
  it("finds the place of Word", () => {
    expect(placeOf(word({ platformSupported: false }))).toBe("unsupported");
    expect(placeOf(word({ wordInstalled: false }))).toBe("missing");
    expect(placeOf(word())).toBe("off");
    expect(placeOf(word({ addinInstalled: true, certificate: "created" }))).toBe("untrusted");
    expect(placeOf(word({ addinInstalled: true, certificate: "trusted" }))).toBe("ready");
    expect(placeOf(word({ addinInstalled: true, certificate: "trusted", connected: true }))).toBe("on");
  });
});

describe("Word", () => {
  const install = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Install" }));
    return within(await screen.findByRole("dialog"));
  };
  it("installs in one act, once the person agreed", async () => {
    const installWord = vi.fn(async () => word({ addinInstalled: true, certificate: "trusted" }));
    await start({}, { installWord });
    render(<DevicesPage />);
    const dialog = await install();
    expect(installWord).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Install" }));
    await screen.findByText(/^Restart Word/);
    expect(installWord).toHaveBeenCalledWith(true);
  });
  it("says why it failed and stays there", async () => {
    const installWord = vi.fn(async () => {
      throw new ClientError("internal", { en: "The password was not given.", fr: "Le mot de passe n’a pas été donné." });
    });
    await start({}, { installWord });
    render(<DevicesPage />);
    const dialog = await install();
    fireEvent.click(dialog.getByRole("button", { name: "Install" }));
    await dialog.findByText("The password was not given.");
  });
});

describe("DeviceRequests", () => {
  it("asks one at a time, and tells the answer to the gateway", async () => {
    await start();
    render(<DeviceRequests />);
    expect(screen.queryByRole("dialog")).toBeNull();
    tell({ type: "device", device: phone() });
    tell({ type: "device", device: phone({ id: "w1", kind: "word", name: "Word", code: "9031", createdAt: day(1), scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } }) });
    screen.getByRole("img", { name: "Code 4 7 1 2" });
    screen.getByText("1 more");
    press("Allow");
    expect(fake.decideDevice).not.toHaveBeenCalled();
    await settle();
    press("Allow");
    await screen.findByRole("img", { name: "Code 9 0 3 1" });
    expect(fake.decideDevice).toHaveBeenCalledWith("p1", true);
    await settle();
    press("Refuse");
    await waitFor(() => expect(fake.decideDevice).toHaveBeenLastCalledWith("w1", false));
  });
  it("never asks on a phone, in Word, or about itself", async () => {
    for (const kind of ["phone", "word"] as const) {
      await start({ devices: [phone({ id: "x" })], me: { deviceId: "me", kind, scope: { sessionId: null, docId: null, canEdit: true, canApprove: kind === "word" } } });
      const { unmount } = render(<DeviceRequests />);
      expect(screen.queryByRole("dialog")).toBeNull();
      unmount();
    }
    await start({ devices: [phone({ id: "me" })] });
    render(<DeviceRequests />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("PairDialog", () => {
  it("shows the code, asks for the phone alone, then says it is connected", async () => {
    await start();
    const onClose = vi.fn();
    render(<><DevicesPage /><PairDialog open onClose={onClose} sessionId="s1" /><DeviceRequests /></>);
    await screen.findByRole("img", { name: "Code to scan" });
    expect(fake.pairPhone).toHaveBeenCalledWith("s1", "d1");
    screen.getByDisplayValue("https://192.168.1.24:47612/#k=abc");
    screen.getByText("3F:A9:1C:07");
    tell({ type: "device", device: phone({ id: "p2" }) });
    await screen.findByRole("img", { name: "Code 4 7 1 2" });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    // Asked once: the page behind does not ask it too. And a key on its way answers nothing.
    expect(screen.getAllByRole("heading", { name: "Allow this phone?" })).toHaveLength(1);
    press("Allow");
    expect(fake.decideDevice).not.toHaveBeenCalled();
    await settle();
    press("Allow");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(fake.decideDevice).toHaveBeenCalledWith("p2", true);
  });
  it("keeps on the page a request that was put off", async () => {
    await start({ devices: [phone({ id: "later" })] });
    render(<><DevicesPage /><DeviceRequests /></>);
    const dialog = await screen.findByRole("dialog");
    expect(screen.queryByRole("region", { name: "Maya’s phone" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await screen.findByRole("region", { name: "Maya’s phone" });
  });
  it("ends the code when it is closed, before the next one is asked", async () => {
    let heard = () => undefined as void;
    const endPairing = vi.fn(() => new Promise<undefined>((done) => { heard = () => done(undefined); }));
    await start({}, { endPairing });
    const { rerender } = render(<PairDialog open onClose={() => undefined} sessionId="s1" />);
    await waitFor(() => expect(fake.pairPhone).toHaveBeenCalledTimes(1));
    expect(endPairing).not.toHaveBeenCalled();
    rerender(<PairDialog open={false} onClose={() => undefined} sessionId="s1" />);
    expect(endPairing).toHaveBeenCalledTimes(1);
    rerender(<PairDialog open onClose={() => undefined} sessionId="s1" />);
    await act(async () => undefined);
    expect(fake.pairPhone).toHaveBeenCalledTimes(1);
    heard();
    await waitFor(() => expect(fake.pairPhone).toHaveBeenCalledTimes(2));
    cleanup();
    heard();
  });
  it("offers a new code when the time is over or it failed", async () => {
    const pairPhone = vi.fn(async () => offer({ expiresAt: day(-1) }));
    await start({}, { pairPhone });
    render(<PairDialog open onClose={() => undefined} sessionId="s1" />);
    await screen.findByText("A code works once, for a short time.");
    pairPhone.mockRejectedValueOnce(new ClientError("internal", { en: "No network.", fr: "Pas de réseau." }));
    press("New code");
    await screen.findByText("No network.");
    pairPhone.mockResolvedValueOnce(offer());
    press("Try again");
    await screen.findByRole("img", { name: "Code to scan" });
  });
});

describe("the list", () => {
  it("shows who has access and removes it at once", async () => {
    await start({ devices: [phone({ id: "p3", status: "offline" })] });
    render(<DevicesPage />);
    const list = await screen.findByRole("list", { name: "Allowed devices" });
    within(list).getByText(/Sees and changes “Letter”/);
    // The title of the conversation is not what this phone gets.
    expect(screen.queryByText(/Budget letter/)).toBeNull();
    press(/Remove access: Maya/);
    await waitFor(() => expect(screen.queryByText("Maya’s phone")).toBeNull());
    expect(fake.revokeDevice).toHaveBeenCalledWith("p3");
  });
  it("is closed on a phone", async () => {
    await start({ me: { deviceId: "me", kind: "phone", scope: { sessionId: "s1", docId: null, canEdit: true, canApprove: false } } });
    render(<DevicesPage />);
    screen.getByText("Use your computer");
    expect(fake.word).not.toHaveBeenCalled();
  });

  it("tells a phone of a whole conversation by its title, and one whose document is closed", async () => {
    const whole = { sessionId: "s1", docId: null, canEdit: true, canApprove: false };
    const closed = { ...whole, docId: "d9" };
    await start({ devices: [phone({ id: "a", status: "connected", scope: whole }), phone({ id: "b", status: "connected", scope: closed })] });
    render(<DevicesPage />);
    expect(screen.getByText(/Sees “Budget letter”/)).toBeTruthy();
    expect(screen.getByText(/Its document is closed/)).toBeTruthy();
  });

  it("says before the yes that a phone uses the memory, only when it does", async () => {
    const scope: Device["scope"] = { sessionId: "s1", docId: null, canEdit: true, canApprove: false, memory: true };
    const says = async (values: Partial<AppState>, asked = scope) => {
      await start({ devices: [phone({ id: crypto.randomUUID(), scope: asked })], ...values });
      render(<DeviceRequests />);
      await screen.findAllByText(/Sees “/);
      const said = screen.queryByText("Uses and changes your memory") !== null;
      cleanup();
      return said;
    };
    expect(await says({})).toBe(true);
    expect(await says({ settings: { ...DEFAULT_SETTINGS, locale: "en", useMemory: false } })).toBe(false);
    expect(await says({ settings: { ...DEFAULT_SETTINGS, locale: "en", memoryOnPhone: false } })).toBe(false);
    expect(await says({ sessions: [{ ...session, memory: false }] })).toBe(false);
    expect(await says({}, { ...scope, canEdit: false })).toBe(false);
    // Paired before phones could use it.
    const { memory: _memory, ...before } = scope;
    expect(await says({}, before)).toBe(false);
  });

  it("names what has no name after its document, never with empty quotation marks", async () => {
    const scope = { sessionId: "s1", docId: null, canEdit: true, canApprove: false };
    for (const [docs, name] of [[session.docs, "Letter"], [[], "Untitled"]] as const) {
      await start({ sessions: [{ ...session, title: "", activeDocId: null, docs: [...docs] }], devices: [phone({ status: "connected", scope })] });
      render(<DevicesPage />);
      expect(screen.getByText(new RegExp(`Sees “${name}”`))).toBeTruthy();
      expect(screen.getByText(`Opens “${name}”`)).toBeTruthy();
      cleanup();
      await start({ sessions: [{ ...session, title: "", activeDocId: null, docs: [...docs] }], devices: [phone({ id: `asks-${name}`, scope })] });
      render(<DeviceRequests />);
      expect((await screen.findAllByText(`Sees “${name}”`)).length).toBeGreaterThan(0);
      cleanup();
    }
  });
});
