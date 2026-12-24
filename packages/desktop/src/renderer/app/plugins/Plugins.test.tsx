import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Plugin, PluginManifest } from "@cocoon/shared";
import { ClientError } from "../../client/types.js";
import { hear, tell } from "../areas.js";
import { freshSince, serversOf, stateOf, webPage } from "./facts.js";
import { PluginsPage } from "./Plugins.js";

const store = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    app: null as unknown,
    client: {} as Record<string, unknown>,
    listeners,
    put(plugins: unknown[]) {
      this.app = { ...(this.app as object), plugins };
      for (const one of listeners) one();
    },
  };
});
vi.mock("../../client/store.js", async () => {
  const { useSyncExternalStore } = await import("react");
  type App = { plugins: unknown[]; me: unknown } | null;
  const useStore = <T,>(pick: (s: { app: App }) => T): T =>
    useSyncExternalStore((on) => (store.listeners.add(on), () => void store.listeners.delete(on)), () => pick({ app: store.app as App }));
  return {
    useStore,
    useLocale: () => "en",
    useMe: () => useStore((s) => s.app?.me),
    usePlugins: () => useStore((s) => s.app?.plugins),
    client: () => store.client,
  };
});

const both = (text: string) => ({ en: text, fr: text });
const manifest = (id: string, more: Partial<PluginManifest> = {}): PluginManifest => ({
  manifestVersion: 1, id, name: both(id), version: "1.0.0", description: both(`${id} description`), author: "Ada", license: "MIT",
  permissions: { network: [], files: "none", externalActions: [] }, ...more,
});
const plugin = (id: string, more: Partial<Plugin> = {}, says: Partial<PluginManifest> = {}): Plugin => ({
  id, manifest: manifest(id, says), source: "installed", enabled: false, state: "off", tools: [], settingsValues: {},
  installedAt: "2026-12-24T12:00:00Z", ...more,
});
const runs = { mcpServers: { main: { command: "node", args: ["my server.js", "--safe"], env: { MODE: "x" } } } };
const letters = { id: "letter", title: both("Write a letter"), description: both("From notes"), prompt: both("…"), appliesTo: ["text" as const] };

let plugins: Plugin[];
function answer(id: string, change: Partial<Plugin>) {
  plugins = plugins.map((one) => (one.id === id ? { ...one, ...change } : one));
  store.put(plugins);
  return Promise.resolve(plugins.find((one) => one.id === id)!);
}
function show(list: Plugin[], id?: string, app: object = {}) {
  plugins = list;
  store.app = { plugins, me: { kind: "desktop" }, host: { nativePicker: true }, ...app };
  return render(<PluginsPage id={id} />);
}
const news = () => screen.getAllByRole("status").map((one) => one.textContent).join("|");

beforeEach(() => {
  window.location.hash = "";
  store.client = {
    patchPlugin: vi.fn((id: string, values: { enabled?: boolean }) =>
      answer(id, values.enabled === undefined ? {} : { enabled: values.enabled, state: values.enabled ? "ready" : "off" })),
    acceptPlugin: vi.fn((id: string) => answer(id, { state: "off", previous: undefined })),
    removePlugin: vi.fn(async (id: string) => {
      plugins = plugins.filter((one) => one.id !== id);
      store.put(plugins);
    }),
    upload: vi.fn(async () => ({ uploadId: "u1", name: "a.zip", size: 1 })),
    pick: vi.fn(async () => ({ grants: [], picked: ["/tmp/a"] })),
    installPlugin: vi.fn(),
    createSession: vi.fn(async () => ({ id: "s1" })),
    openDoc: vi.fn(async () => ({ id: "d1" })),
  };
});
afterEach(cleanup);

describe("what a plugin declares", () => {
  it("shows the exact command, with its spaces and its variables", () => {
    expect(serversOf(manifest("a", runs))).toEqual([{ id: "main", line: 'node "my server.js" --safe', env: ["MODE=x"] }]);
  });
  it("finds only what is new", () => {
    const old = manifest("a", { permissions: { network: ["a.ca"], files: "read", externalActions: [] } });
    const now = manifest("a", { ...runs, permissions: { network: ["a.ca", "b.ca"], files: "write", externalActions: [both("Send")] } });
    expect(freshSince(old, now)).toMatchObject({ programs: true, hosts: ["b.ca"], files: true, actions: [both("Send")], guidance: false, nothing: false });
    expect(freshSince(now, manifest("a", { version: "2" }))).toMatchObject({ programs: false, hosts: [], actions: [] });
    expect(freshSince(old, { ...old, version: "2" }).nothing).toBe(true);
  });
  it("trusts no address that is not a web page", () => {
    expect(webPage("javascript:alert(1)")).toBeNull();
    expect(webPage("https://a.ca/x")?.host).toBe("a.ca");
  });
  it("is not on while it waits for a review", () => {
    expect(stateOf(plugin("a", { enabled: true, state: "review" }))).toBe("review");
  });
});

describe("the page", () => {
  it("turns a plugin on at once and says so", async () => {
    show([plugin("Letters")]);
    fireEvent.click(screen.getByRole("switch", { name: /Letters/ }));
    await waitFor(() => expect(news()).toContain("Letters: On"));
    expect(store.client.patchPlugin).toHaveBeenCalledWith("Letters", { enabled: true });
  });
  it("has no switch before the review", () => {
    show([plugin("Letters", { state: "review" })]);
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Review/ }));
    expect(within(screen.getByRole("dialog")).getByText(/not checked by Cocoon Lab/)).toBeTruthy();
  });
  it("does not turn on what lacks a setting", async () => {
    show([plugin("Letters", {}, { settings: [{ key: "k", label: both("Office"), type: "text", required: true }] })]);
    fireEvent.click(screen.getByRole("switch", { name: /Letters/ }));
    expect(store.client.patchPlugin).not.toHaveBeenCalled();
    expect(window.location.hash).toBe("#/plugins/Letters");
  });
  it("shows both origins, and a search only when there are many", () => {
    show([plugin("Letters"), plugin("Tables", { source: "bundled" })]);
    expect(screen.getAllByRole("list").map((one) => one.getAttribute("aria-label"))).toEqual(["Added by you", "Included"]);
    expect(screen.queryByRole("searchbox")).toBeNull();
    cleanup();
    show(Array.from({ length: 12 }, (_, n) => plugin(`Letters ${n}`)));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ters 11" } });
    expect(screen.getAllByRole("switch")).toHaveLength(1);
  });
  it("is closed to a phone", () => {
    show([plugin("Letters")], undefined, { me: { kind: "phone" } });
    expect(screen.getByText("Use your computer")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
  });
});

describe("the review", () => {
  it("puts what changed on top, and a program must be held", async () => {
    const before = manifest("Letters");
    show([plugin("Letters", { state: "review", previous: before }, { ...runs, version: "2.0.0", permissions: { ...before.permissions, network: ["b.ca"] } })]);
    fireEvent.click(screen.getByRole("button", { name: /Review/ }));
    const fresh = screen.getByTestId("plugin-fresh");
    expect(within(fresh).getByText("b.ca")).toBeTruthy();
    expect(within(fresh).getByText(/Runs a program/)).toBeTruthy();
    expect(within(fresh).queryByText(/your files/)).toBeNull();
    expect(screen.getByText(/node "my server.js" --safe/)).toBeTruthy();
    expect(screen.getByText(/cannot stop a program/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("plugin-allow"));
    expect(store.client.acceptPlugin).not.toHaveBeenCalled();
  });
  it("allows one without a program in one press, then opens it", async () => {
    show([plugin("Letters", { state: "review" })]);
    fireEvent.click(screen.getByRole("button", { name: /Review/ }));
    fireEvent.click(screen.getByTestId("plugin-allow"));
    await waitFor(() => expect(window.location.hash).toBe("#/plugins/Letters"));
    expect(store.client.acceptPlugin).toHaveBeenCalledWith("Letters");
    expect(store.client.patchPlugin).toHaveBeenCalledWith("Letters", { enabled: true });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

it("allows what lacks a setting, and leaves it off", async () => {
  show([plugin("Letters", { state: "review" }, { settings: [{ key: "k", label: both("Office"), type: "text", required: true }] })]);
  fireEvent.click(screen.getByRole("button", { name: /Review/ }));
  fireEvent.click(screen.getByTestId("plugin-allow"));
  await waitFor(() => expect(window.location.hash).toBe("#/plugins/Letters"));
  expect(store.client.patchPlugin).not.toHaveBeenCalled();
});

describe("adding", () => {
  it("says what is wrong in the manifest, in the gateway's words", async () => {
    store.client.installPlugin = vi.fn(async () => {
      throw new ClientError("bad_request", both("« version » is missing"));
    });
    show([]);
    fireEvent.click(screen.getByTestId("plugin-add-open"));
    fireEvent.click(screen.getByRole("button", { name: "Choose a folder" }));
    expect((await screen.findByRole("alert")).textContent).toContain("« version » is missing");
  });
  it("goes on to the review", async () => {
    store.client.installPlugin = vi.fn(async () => plugin("Fresh", { state: "review" }));
    show([]);
    fireEvent.click(screen.getByTestId("plugin-add-open"));
    fireEvent.click(screen.getByRole("button", { name: "Choose a folder" }));
    expect(await screen.findByTestId("plugin-allow")).toBeTruthy();
    expect(store.client.installPlugin).toHaveBeenCalledWith({ path: "/tmp/a" });
  });
});

describe("the detail", () => {
  it("never shows a secret, and sends only what was touched", async () => {
    show([plugin("Letters", { settingsValues: { key: "hidden-value", office: "Lévis" } }, {
      settings: [{ key: "key", label: both("Key"), type: "secret" }, { key: "office", label: both("Office"), type: "text" }],
    })], "Letters");
    expect(document.body.innerHTML).not.toContain("hidden-value");
    expect((screen.getByLabelText("Key") as HTMLInputElement).value).toBe("");
    fireEvent.change(screen.getByLabelText("Office"), { target: { value: "Rimouski" } });
    await act(async () => fireEvent.submit(document.querySelector("form")!));
    expect(store.client.patchPlugin).toHaveBeenCalledWith("Letters", { settings: { office: "Rimouski" } });
  });
  it("turns one tool off", async () => {
    show([plugin("Letters", { enabled: true, state: "ready", tools: [{ name: "find", serverId: "main", description: "Finds", readOnly: true, allowed: true }] }, runs)], "Letters");
    await act(async () => fireEvent.click(screen.getByRole("switch", { name: /find/ })));
    expect(store.client.patchPlugin).toHaveBeenCalledWith("Letters", { tools: { find: false } });
  });
  it("shows the last words of a server that stopped, and starts it again", async () => {
    show([plugin("Letters", { enabled: true, state: "failed", error: both("Cannot find module") }, runs)], "Letters");
    expect(screen.getByText("Cannot find module")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Restart/ })));
    expect(store.client.patchPlugin).toHaveBeenCalledWith("Letters", { enabled: true });
  });
  it("tries a command in a new conversation, beside the work it needs", async () => {
    show([plugin("Letters", { enabled: true, state: "ready" }, { commands: [letters] })], "Letters");
    await act(async () => fireEvent.click(screen.getByTestId("plugin-try-letter")));
    expect(store.client.openDoc).toHaveBeenCalledWith("s1", { kind: "text" });
    expect(window.location.hash).toBe("#/s/s1");
    const heard = vi.fn();
    const stop = hear("compose", heard);
    await waitFor(() => expect(heard).toHaveBeenCalledWith({ text: "/letter", focus: true, command: { pluginId: "Letters", commandId: "letter" } }));
    tell("compose", { text: "next" });
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
  });
  it("offers to remove only what the person added", () => {
    show([plugin("Letters", { source: "bundled" })], "Letters");
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  });
});
