import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient } from "../client/mock/client.js";
import { openOffice } from "./office.js";
import { createFakeWord, p, type FakeOptions, type FakeWord } from "./testing/fakeWord.js";
import { memorySession } from "./testing/tools.js";
import { WordApp } from "./WordApp.js";

/** As long as a person takes to see the next change: what comes sooner is a double press. */
const breath = () => act(() => new Promise((done) => setTimeout(done, 550)));

const host = ({ office, word }: FakeWord) => ({ Office: office, Word: word });

describe("openOffice", () => {
  it("says why it cannot open", async () => {
    const kind = async (options: FakeOptions) => (await openOffice(host(createFakeWord([], options)))).kind;
    expect((await openOffice({})).kind).toBe("missing");
    expect(await kind({ host: null })).toBe("outside");
    expect(await kind({ api: "1.2" })).toBe("old");
    expect(await kind({})).toBe("ready");
    const silent = host(createFakeWord([]));
    silent.Office.onReady = () => new Promise(() => undefined);
    expect((await openOffice(silent, 5)).kind).toBe("outside");
  });
});

describe("WordApp", () => {
  beforeEach(() => vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const reload = vi.fn();
  function open(mock = new MockClient("en", "full", {}, 0)) {
    const connect = () => mock;
    render(<WordApp connect={connect} session={memorySession()} everyMs={5} retryMs={5} reload={reload} />);
    return mock;
  }

  it("says when Office did not load", async () => {
    open();
    expect(await screen.findByText("Word could not load this pane")).toBeTruthy();
    press("Try again");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  /** Signed in, with what one request brought. */
  async function asked(text = "Make it shorter", then = "Accept") {
    const fake = createFakeWord([p("Notice", "Heading1"), p("We are writing to inform you of the work in the lobby.")]);
    for (const [name, value] of Object.entries(host(fake))) vi.stubGlobal(name, value);
    const mock = open();
    await screen.findAllByRole("button", { name: "New request" }, { timeout: 5000 });
    const sessionId = String(fake.settings["cocoon.conversation"]);
    const docId = (await mock.session(sessionId)).docs.find((doc) => doc.origin === "word")!.id;
    await act(async () => void (await mock.send(sessionId, { text, docId })));
    await screen.findByRole("button", { name: then }, { timeout: 5000 });
    return { fake, mock, sessionId };
  }
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const count = () => screen.queryByText(/^\d \/ \d$/)?.textContent;

  it("goes from the code to a change accepted in Word", { timeout: 30_000 }, async () => {
    const { fake } = await asked();
    // Said once: beside the answer, no second line about the same changes.
    expect(screen.queryByRole("button", { name: "Review" })).toBeNull();
    const before = fake.texts().join("\n");
    press("Accept");
    await waitFor(() => expect(fake.texts().join("\n")).not.toBe(before));
    expect(fake.doc.tracking).toBe("Off");
  });

  it("shows a change in the document, goes to the others, and leaves the words when refused", { timeout: 30_000 }, async () => {
    const { fake } = await asked();
    const before = fake.texts().join("\n");
    const first = count();
    expect(fake.doc.selection).toBeNull();
    press("Show in the document");
    await waitFor(() => expect(fake.doc.selection).not.toBeNull());
    if (first) {
      press("Next change");
      await waitFor(() => expect(count()).not.toBe(first));
      press("Previous change");
      await waitFor(() => expect(count()).toBe(first));
    }
    for (let left = Number(first?.split(" / ")[1] ?? 1); left > 0; left -= 1) {
      press("Reject");
      await waitFor(() => expect(left === 1 ? screen.queryByRole("button", { name: "Reject" }) === null : Number(count()?.split(" / ")[1] ?? 1) === left - 1).toBe(true));
      await breath();
    }
    expect(fake.texts().join("\n")).toBe(before);
  });

  it("puts a document Cocoon made into Word, or opens it in Cocoon", { timeout: 30_000 }, async () => {
    const { fake, mock, sessionId } = await asked("Write a letter to the tenants", "Open");
    const made = (await mock.session(sessionId)).docs.find((doc) => doc.origin === "draft")!.id;
    const before = fake.texts().length;
    press("Open");
    press("Close");
    expect(screen.queryByRole("button", { name: "Insert" })).toBeNull();
    press("Open");
    press("Insert");
    await waitFor(() => expect(fake.texts().length).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Insert" })).toBeNull());
    press("Open");
    press("Open in Cocoon");
    await waitFor(async () => expect((await mock.session(sessionId)).activeDocId).toBe(made));
  });

  it("starts a new request about the same document", { timeout: 30_000 }, async () => {
    const { fake, sessionId } = await asked();
    press("New request");
    await waitFor(() => expect(fake.settings["cocoon.conversation"]).not.toBe(sessionId));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Accept" })).toBeNull());
  });

  it("asks again when it was refused", { timeout: 30_000 }, async () => {
    for (const [name, value] of Object.entries(host(createFakeWord([p("Notice")])))) vi.stubGlobal(name, value);
    const mock = new MockClient("en", "full", {}, 0);
    const answer = mock.askState.bind(mock);
    mock.askState = async () => ({ status: "refused" });
    open(mock);
    await screen.findByText("Pane refused", {}, { timeout: 5000 });
    mock.askState = answer;
    press("Ask again");
    await screen.findByRole("button", { name: "New request" }, { timeout: 5000 });
  });

  it("reads the document again when it could not at first", { timeout: 30_000 }, async () => {
    const fake = createFakeWord([p("Notice"), p("The lift is out of order.")]);
    for (const [name, value] of Object.entries(host(fake))) vi.stubGlobal(name, value);
    const mock = new MockClient("en", "full", {}, 0);
    const state = mock.state.bind(mock);
    mock.state = () => Promise.reject(new Error("not now"));
    open(mock);
    await screen.findByText("Could not read your document", {}, { timeout: 5000 });
    mock.state = state;
    press("Try again");
    await screen.findByRole("button", { name: "New request" }, { timeout: 5000 });
  });

  it("says when it is behind the document, and catches up on a press", { timeout: 30_000 }, async () => {
    const { fake } = await asked();
    fake.fail(1);
    press("New request");
    await screen.findByText("Not up to date", {}, { timeout: 5000 });
    press("Try again");
    await waitFor(() => expect(screen.queryByText("Not up to date")).toBeNull());
  });
});
