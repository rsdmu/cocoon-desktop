import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppState, type Approval } from "@cocoon/shared";
import { startStore } from "../../client/store.js";
import type { CocoonClient } from "../../client/types.js";
import { ApprovalCard } from "./Approval.js";

// A machine that builds at the same time is slow; the time is not what is tested.
vi.setConfig({ testTimeout: 30_000 });

const approval = (more: Partial<Approval> = {}): Approval => ({
  id: "ap", sessionId: "s", messageId: "m", actionType: "send_email", connectorId: "google_workspace", title: "Email to Marie",
  summary: "", targetDescription: "marie@example.org", payloadPreview: "Hello Marie", createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 600_000).toISOString(), status: "pending",
  facts: [{ label: { en: "Subject", fr: "Objet" }, value: "Lease" }], ...more,
});
const decide = vi.fn();

async function start(canApprove = true) {
  const state = {
    settings: DEFAULT_SETTINGS, sessions: [], devices: [], plugins: [], grants: [],
    connectors: [{ id: "google_workspace", name: "Google", account: "me@example.org" }],
    me: { deviceId: "x", kind: "browser", scope: { sessionId: null, docId: null, canEdit: true, canApprove } },
  } as unknown as AppState;
  await startStore({
    decide, state: async () => state,
    events: (_: unknown, link: (state: "on") => void) => (link("on"), () => undefined),
  } as unknown as CocoonClient);
}

beforeEach(() => start());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("ApprovalCard", () => {
  it("shows all that leaves and names the act", async () => {
    decide.mockResolvedValue(approval({ status: "approved" }));
    render(<ApprovalCard approval={approval()} />);
    const card = screen.getByRole("alertdialog", { name: "Send this email?" });
    for (const words of ["marie@example.org", "Lease", "me@example.org · Google", "Hello Marie"]) expect(card.textContent).toContain(words);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    fireEvent.click(screen.getByRole("button", { name: "Don’t send" }));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    expect(decide).toHaveBeenCalledWith("ap", true);
  });

  it("shows the same words once, and hides none", () => {
    const label = (en: string) => ({ en, fr: en });
    const facts = [{ label: label("Message"), value: "Hello Marie" }, { label: label("Destination"), value: "Google (me@example.org)" }, { label: label("Subject"), value: "Lease" }];
    render(<ApprovalCard approval={approval({ facts })} />);
    const shown = screen.getByTestId("approval").textContent!;
    for (const words of ["Hello Marie", "me@example.org", "Lease", "marie@example.org"]) expect(shown.split(words)).toHaveLength(2);
    // To whom, what it is, from whom.
    expect([...document.querySelectorAll("dt")].map((one) => one.textContent)).toEqual(["To", "Subject", "From"]);
    cleanup();
    // A subject that says the same as the message is still a subject.
    render(<ApprovalCard approval={approval({ facts: [{ label: label("Subject"), value: "Hello Marie" }, facts[0]] })} />);
    expect(screen.getByText("Subject").nextElementSibling!.textContent).toBe("Hello Marie");
    expect(screen.getByRole("region").textContent).toBe("Hello Marie");
    cleanup();
    // The name of a file stays, its fingerprint is not for reading. A plugin's own lines all stay.
    const file = [{ label: label("File"), value: "Lease.docx" }, { label: label("File fingerprint"), value: "f14c" }];
    for (const [actionType, hidden] of [["upload_file", true], ["share_file", false]] as const) {
      render(<ApprovalCard approval={approval({ actionType, payloadPreview: "Lease.docx", facts: file })} />);
      expect(screen.getByTestId("approval").textContent).toContain("Lease.docx");
      expect(screen.queryByText("f14c") === null).toBe(hidden);
      cleanup();
    }
    // Another account than the one connected now is said as it came.
    render(<ApprovalCard approval={approval({ facts: [{ label: label("Destination"), value: "Google (other@example.org)" }] })} />);
    expect(screen.getByTestId("approval").textContent).toContain("other@example.org");
  });

  it("lets a phone see and not decide", async () => {
    await start(false);
    render(<ApprovalCard approval={approval()} />);
    expect(screen.getByText("Decide on your computer")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("takes the focus of the conversation only, never from a sentence, never on a button", () => {
    const view = (value: string, inside: boolean) => (
      <div className={inside ? "ch-chat" : ""}><textarea defaultValue={value} /><div id="slot" /></div>
    );
    for (const [value, inside, takes] of [["", true, true], ["Dear", true, false], ["", false, false]] as const) {
      const page = render(view(value, inside));
      page.container.querySelector("textarea")!.focus();
      render(<ApprovalCard approval={approval()} />, { container: page.container.querySelector<HTMLElement>("#slot")! });
      const card = screen.getByTestId("approval");
      expect(document.activeElement === card).toBe(takes);
      expect(screen.getByRole("alert").textContent).toBe(takes ? "" : "To decide: Send this email?");
      cleanup();
      document.body.replaceChildren();
    }
  });

  it("counts the last two minutes, then closes by itself", () => {
    vi.useFakeTimers({ now: Date.now() });
    render(<ApprovalCard approval={approval({ expiresAt: new Date(Date.now() + 180_000).toISOString() })} />);
    expect(screen.queryByRole("timer")).toBeNull();
    act(() => void vi.advanceTimersByTime(60_100));
    expect(screen.getByRole("timer").textContent).toMatch(/left/);
    for (let i = 0; i < 122; i += 1) act(() => void vi.advanceTimersByTime(1000));
    expect(screen.getByText("Time ran out")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("says how each one ended", () => {
    for (const [status, words] of [["approved", "Sending"], ["done", "Email sent"], ["denied", "Nothing left this computer."], ["failed", "Not done"]] as const) {
      render(<ApprovalCard approval={approval({ status })} />);
      expect(screen.getByTestId("approval").textContent).toContain(words);
      cleanup();
    }
  });
});
