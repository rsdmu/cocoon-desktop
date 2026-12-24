import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockClient } from "../client/mock/client.js";
import { openOffice } from "./office.js";
import { createFakeWord, p, type FakeOptions, type FakeWord } from "./testing/fakeWord.js";
import { memorySession } from "./testing/tools.js";
import { WordApp } from "./WordApp.js";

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

  function open(mock = new MockClient("en", "full", {}, 0)) {
    const connect = () => mock;
    render(<WordApp connect={connect} session={memorySession()} everyMs={5} retryMs={5} />);
    return mock;
  }

  it("says when Office did not load", async () => {
    open();
    expect(await screen.findByText("Word could not load this pane")).toBeTruthy();
  });

  it("goes from the code to a change accepted in Word", { timeout: 30_000 }, async () => {
    const fake = createFakeWord([p("Notice", "Heading1"), p("We are writing to inform you of the work in the lobby.")]);
    for (const [name, value] of Object.entries(host(fake))) vi.stubGlobal(name, value);
    const mock = open();
    await screen.findAllByRole("button", { name: "More" }, { timeout: 5000 });
    const sessionId = String(fake.settings["cocoon.conversation"]);
    const docId = (await mock.session(sessionId)).docs.find((doc) => doc.origin === "word")!.id;
    await act(async () => void (await mock.send(sessionId, { text: "Make it shorter", docId })));
    fireEvent.click(await screen.findByRole("button", { name: "Review" }, { timeout: 5000 }));
    const before = fake.texts().join("\n");
    fireEvent.click((await screen.findAllByRole("button", { name: "Accept" }))[0]);
    await waitFor(() => expect(fake.texts().join("\n")).not.toBe(before));
    expect(fake.doc.tracking).toBe("Off");
  });
});
