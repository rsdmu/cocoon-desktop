import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasDoc, ChangeSet, Connector, DocOp, EmailContent, SessionDetail } from "@cocoon/shared";

const store = vi.hoisted(() => ({ edit: vi.fn(), settle: vi.fn(), send: vi.fn(), connectors: [] as Connector[], session: null as SessionDetail | null }));
vi.mock("../../../client/store.js", () => ({
  actions: { edit: store.edit, settle: store.settle, send: store.send }, useConnectors: () => store.connectors,
  useLocale: () => "en", useMe: () => ({ kind: "desktop" }), useSession: () => store.session, useSettings: () => ({ locale: "en" }),
}));
vi.mock("../text/BlocksEditor.js", () => ({ BlocksEditor: ({ label }: { label: string }) => <div role="textbox" aria-label={label} /> }));
vi.setConfig({ testTimeout: 30_000 });
const { EmailEditor } = await import("./EmailEditor.js");

const mail = (more: Partial<EmailContent> = {}): EmailContent => ({ to: ["anne@x.ca"], cc: [], subject: "Hello", blocks: [{ id: "b", type: "paragraph", runs: [{ text: "Words" }], author: "user" }], ...more });
const show = (email = mail(), changes: DocOp[] = [], readOnly = false) => {
  const doc: CanvasDoc = { id: "d", title: "", origin: "draft", sourcePath: null, savedPath: null, revision: 1, savedRevision: 0, content: { kind: "email", email }, warnings: [], createdAt: "", updatedAt: "", canUndo: false, canRedo: false };
  const set: ChangeSet = { id: "set", docId: "d", sessionId: "s", messageId: "m", baseRevision: 1, summary: "", createdAt: "", changes: changes.map((op, i) => ({ id: `c${i}`, op, before: "", after: "", status: "pending" })) };
  return render(<EmailEditor doc={doc} sessionId="s" changeSets={[set]} readOnly={readOnly} />);
};
const google: Connector = { id: "google_workspace", name: "Google", account: "me@x.ca", description: { en: "", fr: "" }, state: "on", readOnly: false, hosts: [], capabilities: [{ id: "send_email", label: { en: "", fr: "" }, access: "write", enabled: true }] };

beforeEach(() => { store.edit.mockReset().mockResolvedValue({}); store.settle.mockReset().mockResolvedValue({}); store.send.mockReset().mockResolvedValue({}); store.connectors = []; store.session = null; });
afterEach(cleanup);

describe("EmailEditor", () => {
  it("adds many addresses at once and keeps the wrong one to correct", () => {
    show();
    const to = screen.getByLabelText("To");
    fireEvent.paste(to, { clipboardData: { getData: () => "b@x.ca; nope" } });
    expect(store.edit).toHaveBeenCalledWith("d", [{ op: "set_email", to: ["anne@x.ca", "b@x.ca"] }], { step: false });
    expect((to as HTMLInputElement).value).toBe("nope");
    expect(screen.getByRole("alert").textContent).toContain("nope");
  });
  it("removes the last one with Backspace and writes the subject", () => {
    show();
    fireEvent.keyDown(screen.getByLabelText("To"), { key: "Backspace" });
    expect(store.edit).toHaveBeenLastCalledWith("d", [{ op: "set_email", to: [] }], { step: false });
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Hi" } });
    expect(store.edit).toHaveBeenLastCalledWith("d", [{ op: "set_email", subject: "Hi" }], { step: false });
  });
  it("keeps the copies out of the way until they are asked for", () => {
    show();
    expect(screen.queryByLabelText("Cc")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cc" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Cc"));
  });
  it("shows a proposed subject in place, and a press on it chooses it", () => {
    show(mail(), [{ op: "set_email", subject: "Clearer" }]);
    expect(document.querySelector("ins")!.textContent).toBe("Clearer");
    expect(document.querySelector("del")!.textContent).toBe("Hello");
    const box = screen.getByRole("region", { name: "Change" });
    fireEvent.click(box);
    expect(box.getAttribute("aria-current")).toBe("true");
  });
  it("says how to turn sending on, and with an account only asks in the conversation", async () => {
    const { unmount } = show();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(screen.getByRole("link", { name: "Connect an account to send" }).getAttribute("href")).toBe("#/connections");
    unmount();
    store.connectors = [google];
    show();
    // Pressed twice, it asks once.
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(store.send).toHaveBeenCalledTimes(1);
    // No address: the gateway would take it for a recipient.
    expect(store.send).toHaveBeenCalledWith("s", { docId: "d", text: "Send this email with Google." });
    await waitFor(() => expect(screen.getByRole("button", { name: "Send" }).getAttribute("aria-busy")).toBeNull());
  });
  it("puts one question at a time, and comes back when its time is out", () => {
    vi.useFakeTimers();
    store.connectors = [google];
    const question = (more: object) => ({ messages: [], approvals: [{ status: "pending", actionType: "send_email", expiresAt: new Date(Date.now() + 600_000).toISOString(), ...more }] }) as unknown as SessionDetail;
    store.session = question({});
    show();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    act(() => void vi.advanceTimersByTime(481_000));
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    for (let second = 0; second < 122; second += 1) act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    cleanup();
    store.session = question({ status: "denied" });
    show();
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
    cleanup();
    // Once this email has left, the word says so. Another email of the same page has not.
    for (const [docId, word] of [["d", "Send again"], ["other", "Send"]]) {
      store.session = { ...question({ status: "done", messageId: "m" }), messages: [{ id: "m", docId }] } as unknown as SessionDetail;
      show();
      expect(screen.getByRole("button", { name: word })).toBeTruthy();
      cleanup();
    }
    vi.useRealTimers();
  });
  it("folds the message it answers and cannot be written in when it may not", () => {
    show(mail({ replyTo: { from: "Luc", subject: "Question", date: "2026-12-01T10:00:00Z", text: "When?" } }), [], true);
    expect(document.querySelector("details")!.open).toBe(false);
    expect(screen.getByText("When?")).toBeTruthy();
    expect((screen.getByLabelText("Subject") as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  });
});
