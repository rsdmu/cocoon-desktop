import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Connector, ConnectorId } from "@cocoon/shared";
import { startStore } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { ConnectorPicker, ConnectorsPage } from "./Connectors.js";
import { fakeClient, items, type Fake, type FakeOptions } from "./fixtures.js";
import { addressOf, administratorText, hostOf } from "./state.js";
import { translate } from "../../i18n/index.js";
import { connectorWords } from "../../i18n/connectors.js";

// Finding by role is slow in jsdom, more so on a busy machine.
vi.setConfig({ testTimeout: 20_000 });

const as = (id: ConnectorId, values: Partial<Connector>) => (list: Connector[]) => void Object.assign(list.find((one) => one.id === id)!, values);
const allOn = (list: Connector[]) => list.forEach((one) => Object.assign(one, { state: "on", account: "a@b.ca" }));
async function start(options?: FakeOptions): Promise<Fake> {
  const fake = fakeClient(options);
  await startStore(fake.client);
  return fake;
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const offline = () => Promise.reject(new ClientError("offline", { en: "No network", fr: "Pas de réseau" }));

beforeEach(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false, onchange: null })) as typeof window.matchMedia;
});
afterEach(() => { cleanup(); vi.useRealTimers(); window.location.hash = ""; });

describe("the page", () => {
  it("names each connection, with one switch; an account first shows what it reads", async () => {
    await start();
    render(<ConnectorsPage />);
    const google = within(screen.getByTestId("connector-google_workspace"));
    fireEvent.click(google.getByRole("switch", { name: /Google Workspace/ }));
    expect(window.location.hash).toBe("#/connections/google_workspace");
  });

  it("is not for a phone, and speaks French", async () => {
    await start({ me: "phone", locale: "fr" });
    render(<ConnectorsPage />);
    expect(screen.getByText("Utilisez votre ordinateur")).toBeTruthy();
  });
});

describe("the detail", () => {
  it("says what it reads and reaches before it connects, read only by default", async () => {
    await start();
    render(<ConnectorsPage id="google_workspace" />);
    expect(screen.getByText("Read and search mail")).toBeTruthy();
    expect(screen.getByText("gmail.googleapis.com")).toBeTruthy();
    expect(screen.getByText("Never sends or changes anything")).toBeTruthy();
  });

  it("goes from sign-in to on, and moves the focus", async () => {
    const fake = await start();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<ConnectorsPage id="google_workspace" />);
    button("Sign in").focus();
    press("Sign in");
    const heading = await screen.findByRole("heading", { name: "Finish in your browser" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    press("Open again");
    expect(open).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth", "_blank", "noopener,noreferrer");
    act(() => void fake.set("google_workspace", { state: "on", account: "a@b.ca", signIn: undefined }));
    await waitFor(() => expect(document.activeElement?.textContent).toBe("What Cocoon may do here"));
    expect(screen.getAllByText("a@b.ca").length).toBeGreaterThan(0);
  });

  it("shows the code letter by letter, and offers a new one when time runs out", async () => {
    const connect = vi.fn(fakeClient().client.connect);
    const signIn = { url: "https://microsoft.com/devicelogin", code: "AB12", expiresAt: new Date(Date.now() + 1500).toISOString() };
    await start({ change: as("microsoft_365", { state: "signing_in", signIn }), over: { connect } });
    render(<ConnectorsPage id="microsoft_365" />);
    expect(screen.getByText("Code: A, B, 1, 2")).toBeTruthy();
    await screen.findByText(/Time ran out/, {}, { timeout: 4000 });
    press("New code");
    await waitFor(() => expect(connect).toHaveBeenCalledWith("microsoft_365"));
  });

  it("keeps a secret out of sight, asks for what is missing, and saves only what was typed", async () => {
    const setupConnector = vi.fn(async () => ({}) as Connector);
    await start({ over: { setupConnector } });
    render(<ConnectorsPage id="microsoft_365" />);
    expect(screen.getByText("Set")).toBeTruthy();
    expect(screen.queryByLabelText(/Secret value/)).toBeNull();
    press("Save");
    expect(screen.getByText("Fill this in.")).toBeTruthy();
    expect(setupConnector).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: /Application number/ }), { target: { value: " 123 " } });
    press("Save");
    await waitFor(() => expect(setupConnector).toHaveBeenCalledWith("microsoft_365", { clientId: "123" }));
  });

  it("asks for the values first, and says where they are only when asked", async () => {
    await start({ change: (list) => list.forEach((one) => one.setup?.forEach((field) => { field.filled = false; })) });
    render(<ConnectorsPage id="microsoft_365" />);
    const words = () => screen.getAllByRole("button").map((one) => one.textContent);
    const main = () => document.querySelector(".ct-panel .ct-button-solid")?.textContent;
    const copyFirst = () => words().findIndex((one) => one?.includes("Copy the message")) < words().findIndex((one) => one?.includes("Save"));
    expect(copyFirst()).toBe(true);
    expect(main()).toContain("Copy the message to send");
    expect(document.querySelector("details")?.open).toBe(false);
    fireEvent.change(screen.getByRole("textbox", { name: /Application number/ }), { target: { value: "123" } });
    expect(main()).toContain("Save");
    // Nothing moved under the finger.
    expect(copyFirst()).toBe(true);
  });

  it("says offline in words when the sign-in cannot start", async () => {
    await start({ over: { connect: offline } });
    render(<ConnectorsPage id="google_workspace" />);
    press("Sign in");
    expect(await screen.findByText("No network")).toBeTruthy();
  });

  it("allows it to prepare, then signs in again", async () => {
    const patchConnector = vi.fn(async () => ({ state: "expired" }) as Connector);
    await start({ change: allOn, over: { patchConnector } });
    render(<ConnectorsPage id="google_workspace" />);
    fireEvent.click(screen.getByRole("switch", { name: "Prepare emails and files" }));
    await screen.findByRole("heading", { name: "Finish in your browser" });
    expect(patchConnector).toHaveBeenCalledWith("google_workspace", { readOnly: false });
  });

  it("asks before it disconnects", async () => {
    await start({ change: allOn });
    render(<ConnectorsPage id="google_workspace" />);
    press("Disconnect");
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/forgets this account/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Disconnect" }));
    await screen.findByRole("button", { name: "Sign in" });
  });
});

describe("a row that failed", () => {
  it("tries again at once: the word does what it says", async () => {
    const connect = vi.fn(offline);
    await start({ change: as("google_workspace", { state: "failed" }), over: { connect } });
    render(<ConnectorsPage />);
    press("Try again");
    expect(connect).toHaveBeenCalledWith("google_workspace");
    expect(window.location.hash).toBe("#/connections/google_workspace");
  });
});

describe("the picker", () => {
  it("waits for the last key, keeps what is chosen, and attaches all of it", async () => {
    const connectorItems = vi.fn(async (id: ConnectorId, query: string) => items(id).filter((one) => one.title.includes(query)));
    await start({ change: allOn, over: { connectorItems } });
    const onPick = vi.fn();
    const onClose = vi.fn();
    render(<ConnectorPicker connectorId="google_workspace" onPick={onPick} onClose={onClose} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: /dernière version/ }));
    const search = screen.getByRole("searchbox");
    for (const value of ["é", "éc", "écoles"]) fireEvent.change(search, { target: { value } });
    await waitFor(() => expect(screen.getAllByRole("checkbox")).toHaveLength(1));
    expect(connectorItems.mock.calls.map((call) => call[1])).toEqual(["", "écoles"]);
    search.focus();
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("checkbox"));
    press("Attach 2");
    expect(onPick.mock.calls.map(([one]) => one.itemId)).toEqual(["m1", "m2"]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows the way back when the sign-in ended", async () => {
    await start({ change: as("google_workspace", { state: "expired" }) });
    const onClose = vi.fn();
    render(<ConnectorPicker connectorId="google_workspace" onPick={vi.fn()} onClose={onClose} />);
    press("Sign in again");
    expect(onClose).toHaveBeenCalled();
    expect(window.location.hash).toBe("#/connections/google_workspace");
  });

  it("tries again after a failure", async () => {
    const connectorItems = vi.fn(async () => items("google_workspace")).mockImplementationOnce(offline);
    await start({ change: allOn, over: { connectorItems } });
    render(<ConnectorPicker connectorId="google_workspace" onPick={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect((await screen.findAllByRole("checkbox")).length).toBe(4);
  });

  it("checks an address before the page is attached", async () => {
    await start({ change: allOn });
    const onPick = vi.fn();
    render(<ConnectorPicker connectorId="browser" onPick={onPick} onClose={vi.fn()} />);
    const field = screen.getByRole("textbox", { name: /Address/ });
    fireEvent.change(field, { target: { value: "hello" } });
    press("Check");
    expect(screen.getByText(/Not a web address/)).toBeTruthy();
    fireEvent.change(field, { target: { value: "www.quebec.ca" } });
    press("Check");
    await screen.findByText("Address ready");
    await waitFor(() => expect(button("Attach").getAttribute("aria-disabled")).toBeNull());
    press("Attach");
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ kind: "connector", connectorId: "browser", itemId: "https://www.quebec.ca/" }));
  });
});

describe("the rules", () => {
  it("accepts only web addresses, and opens only https", () => {
    expect(addressOf("quebec.ca/a")).toBe("https://quebec.ca/a");
    for (const bad of ["", "two words", "javascript:alert(1)", "file:///etc/passwd", "https://me:pw@site.ca", "localhost"]) expect(addressOf(bad)).toBeNull();
    expect(hostOf("javascript:alert(1)")).toBeNull();
  });

  it("writes to the administrator without any value", () => {
    const connector = fakeClient().client;
    return connector.connectors().then((list) => {
      const text = administratorText(list[1], translate(connectorWords, "en"), (both) => both.en);
      expect(text).toContain("Application number");
      expect(text).toContain("graph.microsoft.com");
    });
  });
});
