import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppState, type MemoryLine, type Settings, type UpdateStatus, type ContentAfter, type RemovalResult } from "@cocoon/shared";
import { startStore } from "../../client/store.js";
import { ClientError, type CocoonClient } from "../../client/types.js";
import { Toasts } from "@cocoon/kit";
import type { SettingsSection } from "../areas.js";
import { SettingsPage } from "./Settings.js";

const model: AppState["model"] = {
  ready: false, recommendedTier: "small", recommendedVariantId: "q4", activeTier: null, activeVariantId: null, activeQuantization: null,
  installedModelPresent: false, runtimePresent: true, canUpgradePrecision: false, upgradeTargetQuantization: null, canRollback: false,
  rollbackCount: 0, warningsEn: [], warningsFr: [], storageIsSsd: true, freeDiskGb: 120, totalRamGb: 16, keptBytes: 0,
};
const updates: UpdateStatus = { currentVersion: "0.2.0", optIn: false, available: null, canRollback: false, previousVersion: null, lastCheckedAt: null };

async function open(section: SettingsSection, given: { settings?: Partial<Settings>; app?: Partial<AppState>; client?: Partial<CocoonClient> } = {}) {
  let settings: Settings = { ...DEFAULT_SETTINGS, ...given.settings };
  const app: AppState = {
    version: "0.2.0", settings, sessions: [], connectors: [], plugins: [], devices: [], examples: [], model,
    grants: [{ id: "g1", path: "/Users/a/Contracts", kind: "directory", grantedAt: "2026-12-24T10:00:00Z", readOnly: false }],
    me: { deviceId: "d", kind: "desktop", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } },
    host: { nativePicker: true, pdf: true, reveal: true },
    ...given.app,
  };
  const fake = {
    state: vi.fn(async () => ({ ...app, settings })),
    events: vi.fn(() => () => undefined),
    patchSettings: vi.fn(async (values: Partial<Settings>) => (settings = { ...settings, ...values })),
    resetSettings: vi.fn(async (keys: string[] = []) => {
      const first = Object.fromEntries(keys.map((key) => [key, DEFAULT_SETTINGS[key as keyof Settings]]));
      return (settings = { ...settings, ...first });
    }),
    deleteAllSessions: vi.fn(async () => undefined),
    memory: vi.fn(async () => []),
    copies: vi.fn(async () => ({ files: 0, bytes: 0 })),
    revokeGrant: vi.fn(async () => undefined),
    pick: vi.fn(async () => ({ grants: app.grants, picked: ["/Users/a/Letters"] })),
    grantPath: vi.fn(async (path: string) => ({ id: "g2", path, kind: "directory", grantedAt: "", readOnly: false })),
    prepareModel: vi.fn(async () => undefined),
    updates: vi.fn(async () => updates),
    upload: vi.fn(async () => ({ uploadId: "u1", name: "m.json", size: 2 })),
    checkUpdate: vi.fn(async () => ({ ...updates, available: { version: "0.3.0", notes: { en: "Faster.", fr: "Plus rapide." }, sizeBytes: 9e7 } })),
    diagnostics: vi.fn(async () => ({
      appVersion: "0.2.0", tier: "small", platform: "darwin", arch: "arm64", totalRamGb: 16, cpuCores: 8, runtimeEngine: "llama.cpp",
      runtimeVersion: "b1", modelFilename: "Nanbeige4.3-3B-Q4_K_M.gguf", modelLicense: "Apache-2.0", modelLoaded: true, executionMode: "cpu",
      contextTokens: 8192, offlineMode: true, telemetryEnabled: false, approvedFolderCount: 1,
    })),
    licences: vi.fn(async () => "Licence text"),
    ...given.client,
  };
  await startStore(fake as unknown as CocoonClient);
  render(<><SettingsPage section={section} /><Toasts /></>);
  return { fake, now: () => settings };
}

// Many suites run at once on one computer: a slow answer is not a failure.
configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 20000 });
afterEach(cleanup);

describe("SettingsPage", () => {
  it("saves a choice at once and says so", async () => {
    const { fake } = await open("general");
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(fake.patchSettings).toHaveBeenCalledWith({ theme: "dark" });
    expect(await screen.findByText("Saved")).toBeTruthy();
  });

  it("resets the settings, and undoes it", async () => {
    const { fake, now } = await open("general", { settings: { theme: "dark", tone: "warm" } });
    fireEvent.click(screen.getByText("Reset", { selector: ".st-more *" }).closest("button")!);
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(now().theme).toBe("dark"));
    expect(fake.resetSettings).toHaveBeenCalledWith(["theme", "textSize", "tone", "terminology", "shortcuts"]);
    await waitFor(() => expect(now().tone).toBe("warm"));
  });

  it("keeps a half written word, saves a whole one", async () => {
    const { fake } = await open("writing");
    fireEvent.click(screen.getByRole("button", { name: "Add a word" }));
    const use = screen.getByRole("textbox", { name: "Use" });
    fireEvent.change(use, { target: { value: "client" } });
    fireEvent.blur(use);
    expect(fake.patchSettings).not.toHaveBeenCalled();
    const instead = screen.getByRole("textbox", { name: "Instead of" });
    fireEvent.change(instead, { target: { value: "customer" } });
    fireEvent.blur(instead);
    expect(fake.patchSettings).toHaveBeenCalledWith({ terminology: [{ use: "client", insteadOf: "customer" }] });
  });

  it("saves the signature when the field is left", async () => {
    const { fake } = await open("writing", { settings: { letterhead: { name: "Atelier", signature: "" } } });
    const field = screen.getByRole("textbox", { name: "Signature" });
    fireEvent.change(field, { target: { value: "A. Roy" } });
    fireEvent.blur(field);
    expect(fake.patchSettings).toHaveBeenCalledWith({ letterhead: { name: "Atelier", signature: "A. Roy" } });
  });

  it("chooses the save folder", async () => {
    const { fake } = await open("general");
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    await waitFor(() => expect(fake.patchSettings).toHaveBeenCalledWith({ saveFolder: "/Users/a/Letters" }));
  });

  it("takes an access back", async () => {
    const { fake } = await open("files");
    fireEvent.click(screen.getByRole("button", { name: /Contracts/ }));
    await waitFor(() => expect(fake.revokeGrant).toHaveBeenCalledWith("g1"));
  });

  it("asks for a path where there is no picker", async () => {
    const { fake } = await open("files", { app: { host: { nativePicker: false, pdf: false, reveal: false } } });
    fireEvent.click(screen.getByRole("button", { name: "Add a folder" }));
    fireEvent.change(await screen.findByRole("textbox", { name: "Folder path" }), { target: { value: " /tmp/x " } });
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await waitFor(() => expect(fake.grantPath).toHaveBeenCalledWith("/tmp/x", "folder"));
  });

  it("asks before it keeps conversations for less time, not for more", async () => {
    const { fake } = await open("privacy");
    const keep = screen.getByRole("combobox", { name: "Keep requests and drafts" });
    expect(within(keep).getByRole<HTMLOptionElement>("option", { selected: true }).label).toBe("Until I delete them");
    fireEvent.change(keep, { target: { value: "0" } });
    expect(fake.patchSettings).not.toHaveBeenCalled();
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(fake.patchSettings).toHaveBeenLastCalledWith({ keepHistoryDays: 0 }));
    fireEvent.change(keep, { target: { value: "365" } });
    await waitFor(() => expect(fake.patchSettings).toHaveBeenLastCalledWith({ keepHistoryDays: 365 }));
    fireEvent.change(keep, { target: { value: "always" } });
    await waitFor(() => expect(fake.patchSettings).toHaveBeenLastCalledWith({ keepHistoryDays: null }));
    expect(fake.patchSettings).toHaveBeenCalledTimes(3);
  });

  it("lists what is remembered, to write again and to delete", async () => {
    const lines: MemoryLine[] = [
      { id: "m1", text: "The office closes at 4 pm", createdAt: "2025-12-27T12:00:00Z", session: { id: "s1", title: "Office hours" } },
      { id: "m2", text: "The office closes at 5 pm", createdAt: "2025-11-03T12:00:00Z", replacedAt: "2025-12-27T12:00:00Z" },
    ];
    const refusal = new ClientError("bad_request", { en: "A password is not kept.", fr: "Un mot de passe n’est pas gardé." });
    const changeMemory = vi.fn(async (id: string, text: string) => {
      if (text === "secret") throw refusal;
      return { ...lines[0], id, text };
    });
    const deleteMemory = vi.fn(async () => undefined);
    const deleteAllMemory = vi.fn(async () => undefined);
    const { fake } = await open("memory", { client: { memory: async () => lines, changeMemory, deleteMemory, deleteAllMemory } });
    await screen.findByText("The office closes at 4 pm");
    // What was replaced is said, and can only be deleted.
    screen.getByText(/Replaced on/);
    expect(screen.getAllByRole("button", { name: /^Change/ })).toHaveLength(1);
    const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "What to remember" });
    fireEvent.click(screen.getByRole("button", { name: /^Change/ }));
    fireEvent.change(field(), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("A password is not kept.");
    fireEvent.keyDown(field(), { key: "Escape" });
    screen.getByText("The office closes at 4 pm");
    fireEvent.click(screen.getByRole("button", { name: /^Change/ }));
    fireEvent.change(field(), { target: { value: "The office closes at 3 pm" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("The office closes at 3 pm");
    // One press asks, the next deletes.
    fireEvent.click(screen.getByRole("button", { name: /^Delete “The office closes at 5/ }));
    expect(deleteMemory).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    await waitFor(() => expect(screen.queryByText("The office closes at 5 pm")).toBeNull());
    expect(deleteMemory).toHaveBeenCalledExactlyOnceWith("m2");
    fireEvent.click(screen.getByRole("switch", { name: /^Use memory/ }));
    await waitFor(() => expect(fake.patchSettings).toHaveBeenCalledWith({ useMemory: false }));
    expect(deleteAllMemory).not.toHaveBeenCalled();
  });

  it("removes Cocoon with the choice made for the content, and says why it could not", async () => {
    const removeApp = vi.fn(async (): Promise<RemovalResult> => ({ ok: false, why: "busy" }));
    const host = { nativePicker: true, pdf: true, reveal: true, removal: ["keep", "days90", "delete"] as ContentAfter[] };
    await open("privacy", { app: { host }, client: { removeApp } });
    fireEvent.click(screen.getByText("Advanced"));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByRole<HTMLInputElement>("radio", { name: /^Keep my requests/ }).checked).toBe(true);
    fireEvent.click(dialog.getByRole("radio", { name: /90 days/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Remove" }));
    await dialog.findByText(/^An answer is being written/);
    expect(removeApp).toHaveBeenCalledExactlyOnceWith("days90");
    // To delete, one press is not enough.
    removeApp.mockResolvedValue({ ok: true });
    fireEvent.click(dialog.getByRole("radio", { name: /^Delete them now/ }));
    fireEvent.click(dialog.getByRole("button", { name: /^Remove|^Hold/ }));
    expect(removeApp).toHaveBeenCalledTimes(1);
  });

  it("deletes the copies of replaced files, held, and only where there are some", async () => {
    const deleteCopies = vi.fn(async () => ({ files: 1, bytes: 2_000_000 }));
    await open("privacy", { client: { copies: async () => ({ files: 3, bytes: 12_400_000 }), deleteCopies } });
    fireEvent.click(screen.getByText("Advanced"));
    await screen.findByText(/^12 MB/);
    const act = screen.getByRole("button", { name: /Copies of replaced files/ });
    // A second press counts only after the time of a drumming finger.
    const twice = async () => {
      fireEvent.click(act);
      await new Promise((go) => setTimeout(go, 800));
      fireEvent.click(act);
    };
    fireEvent.click(act);
    expect(deleteCopies).not.toHaveBeenCalled();
    fireEvent.keyDown(act, { key: "Escape" });
    await twice();
    // One is left: it is said, and still counted.
    await screen.findByText("Some could not be deleted. Try again.");
    await screen.findByText(/^2 MB/);
    deleteCopies.mockResolvedValue({ files: 0, bytes: 0 });
    await waitFor(() => expect(act.getAttribute("aria-busy")).toBeNull());
    await twice();
    await waitFor(() => expect(screen.queryByText("Copies of replaced files")).toBeNull());
  });

  it("does not offer to remove Cocoon where the window cannot", async () => {
    await open("privacy");
    fireEvent.click(screen.getByText("Advanced"));
    await screen.findByText("Delete all requests and drafts");
    expect(screen.queryByText("Remove Cocoon")).toBeNull();
  });

  it("changes a shortcut, tells a conflict, and swaps", async () => {
    const { fake, now } = await open("shortcuts");
    fireEvent.click(screen.getByRole("button", { name: /^Save:/ }));
    fireEvent.keyDown(window, { key: "F8", code: "F8" });
    await waitFor(() => expect(now().shortcuts.save).toBe("F8"));
    fireEvent.click(screen.getByRole("button", { name: /^Search:/ }));
    fireEvent.keyDown(window, { key: "F8", code: "F8" });
    expect(await screen.findByText(/“Save”/)).toBeTruthy();
    expect(fake.patchSettings).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Swap" }));
    await waitFor(() => expect(now().shortcuts).toMatchObject({ search: "F8", save: "Mod+F" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset “Save”" }));
    await waitFor(() => expect(now().shortcuts.save).toBe("Mod+S"));
  });

  it("installs the assistant without a technical name outside of the details", async () => {
    const { fake } = await open("model");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Install" })));
    expect(fake.prepareModel).toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/llama|gguf|nanbeige|qwen/i);
  });

  it("checks an update file only once updates are allowed", async () => {
    const { fake } = await open("updates");
    fireEvent.click(await screen.findByRole("switch"));
    const input = await waitFor(() => {
      const found = document.querySelector<HTMLInputElement>('input[type="file"]');
      if (!found) throw new Error("no file field");
      return found;
    });
    fireEvent.change(input, { target: { files: [new File(["{}"], "m.json", { type: "application/json" })] } });
    expect(await screen.findByText("Version 0.3.0 available")).toBeTruthy();
    expect(fake.checkUpdate).toHaveBeenCalledWith("u1");
  });

  it("folds the technical names, and opens the legal texts", async () => {
    await open("about");
    await waitFor(() => expect(document.querySelector("details")?.textContent).toContain("Nanbeige4.3-3B"));
    fireEvent.click(screen.getByRole("button", { name: "Licences" }));
    expect(await within(await screen.findByRole("dialog")).findByText("Licence text")).toBeTruthy();
  });

  it("sends a phone back to the computer", async () => {
    await open("general", { app: { me: { deviceId: "p", kind: "phone", scope: { sessionId: "s", docId: null, canEdit: false, canApprove: false } } } });
    expect(screen.getByText("Use your computer")).toBeTruthy();
  });
});
