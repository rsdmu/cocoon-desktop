import { act, cleanup, render, screen } from "@testing-library/react";
import { blockText, type Block, type CanvasDoc, type DocOp } from "@cocoon/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toasts } from "@cocoon/kit";
import { blocksOf } from "./edits/ops.js";
import type { MockClient } from "./mock/client.js";
import { startMock } from "./mock/start.js";
import { getState } from "./state.js";
import { ClientError, actions, client, untilChanged, useMessage, useMessageIds, useSession } from "./store.js";

const words = (doc: CanvasDoc, id: string): string => {
  const block = blocksOf(doc.content).find((one) => one.id === id);
  return block ? blockText(block) : "(gone)";
};
const letter = () => getState().docs.d_letter;
const blockOf = (id: string): Block => blocksOf(letter().content).find((one) => one.id === id)!;
const write = (id: string, text: string): DocOp => ({ op: "replace_block", blockId: id, block: { id, type: "paragraph", author: "user", runs: [{ text }] } });

let mock: MockClient;
beforeEach(async () => {
  mock = await startMock({ locale: "en", theme: "light", pace: 0 });
  await actions.openSession("s_letter");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("edit", () => {
  it("shows at once and sends one joined request", async () => {
    const send = vi.spyOn(mock, "applyOps");
    const first = actions.edit("d_letter", [write("b_date", "a")]);
    const second = actions.edit("d_letter", [write("b_date", "ab")]);
    expect(words(letter(), "b_date")).toBe("ab");
    await Promise.all([first, second]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][2]).toHaveLength(1);
    expect(letter().revision).toBe(4);
  });

  it("keeps what is typed while a request is on its way", async () => {
    const first = actions.edit("d_letter", [write("b_date", "one")]);
    const going = client().save("d_letter", { format: "docx", mode: "copy" });
    const second = actions.edit("d_letter", [write("b_hello", "two")]);
    await Promise.all([first, going, second]);
    expect([words(letter(), "b_date"), words(letter(), "b_hello")]).toEqual(["one", "two"]);
  });

  it("replays on the document of someone else when the place is free", async () => {
    await mock.applyOps("d_letter", 3, [write("b_hello", "theirs")]);
    const landed = actions.edit("d_letter", [write("b_date", "mine")]);
    expect(words(letter(), "b_date")).toBe("mine");
    await landed;
    expect([words(letter(), "b_hello"), words(letter(), "b_date")]).toEqual(["theirs", "mine"]);
  });

  it("gives the text back when someone changed the same place", async () => {
    render(<Toasts />);
    const mine = actions.edit("d_letter", [write("b_date", "mine")]);
    await act(async () => {
      await mock.applyOps("d_letter", 3, [write("b_date", "theirs")]);
      await mine;
    });
    expect(words(letter(), "b_date")).toBe("theirs");
    const restore = await screen.findByRole("button", { name: "Restore my text" });
    await act(async () => restore.click());
    expect(words(letter(), "b_date")).toBe("mine");
    await act(() => client().save("d_letter", { format: "docx", mode: "copy" }).then(() => undefined));
    expect(words(await mock.doc("d_letter"), "b_date")).toBe("mine");
  });

  it("keeps the words when the link is off, and sends them later", async () => {
    const real = mock.applyOps.bind(mock);
    const send = vi.spyOn(mock, "applyOps").mockRejectedValueOnce(new ClientError("offline", { en: "off", fr: "off" })).mockImplementation(real);
    const landed = actions.edit("d_letter", [write("b_date", "kept")]);
    await expect(client().undo("d_letter")).rejects.toMatchObject({ code: "offline" });
    expect(words(letter(), "b_date")).toBe("kept");
    await landed;
    expect(send).toHaveBeenCalledTimes(2);
    expect(words(await mock.doc("d_letter"), "b_date")).toBe("kept");
  });

  it("sends an act that is undone alone by itself, also after the link was off", async () => {
    const real = mock.applyOps.bind(mock);
    const send = vi.spyOn(mock, "applyOps").mockRejectedValueOnce(new ClientError("offline", { en: "off", fr: "off" })).mockImplementation(real);
    void actions.edit("d_letter", [write("b_date", "a")]);
    void actions.edit("d_letter", [write("b_date", "typed")]);
    await expect(client().undo("d_letter")).rejects.toMatchObject({ code: "offline" });
    void actions.edit("d_letter", [write("b_date", "BOLD")], { step: true });
    void actions.edit("d_letter", [write("b_date", "BOLD a")]);
    await actions.edit("d_letter", [write("b_date", "BOLD and more")]);
    expect(send.mock.calls.slice(1).map(([, , ops, step]) => [ops.length, step])).toEqual([[1, false], [1, true], [1, false]]);
    await actions.undo("d_letter");
    expect(words(letter(), "b_date")).toBe("BOLD");
    await actions.undo("d_letter");
    expect(words(letter(), "b_date")).toBe("typed");
  });

  it("keeps what is said apart from what is typed, and all of one dictation together", async () => {
    const send = vi.spyOn(mock, "applyOps");
    void actions.edit("d_letter", [write("b_date", "typed")]);
    void actions.edit("d_letter", [write("b_date", "typed, said")], { step: "v_1" });
    void actions.edit("d_letter", [write("b_date", "typed, said on")], { step: "v_1" });
    void actions.edit("d_letter", [write("b_date", "typed, said on, again")], { step: "v_2" });
    await actions.edit("d_letter", [write("b_date", "by hand")]);
    expect(send.mock.calls.map(([, , ops, step]) => [ops.length, step])).toEqual([[1, false], [1, "v_1"], [1, "v_2"], [1, false]]);
  });

  it("sends all that waits in one request when the page goes away", async () => {
    const send = vi.spyOn(mock, "applyOps");
    void actions.edit("d_letter", [write("b_date", "typed")]);
    const last = actions.edit("d_letter", [write("b_hello", "bold")], { step: true });
    window.dispatchEvent(new Event("pagehide"));
    expect(send.mock.calls.map(([, , ops]) => ops.length)).toEqual([2]);
    window.dispatchEvent(new Event("pageshow"));
    await last;
  });

  describe("a page that goes away while a change is on its way", () => {
    /** The first request has no answer until `answer()`. */
    const slow = () => {
      const real = mock.applyOps.bind(mock);
      let answer = () => undefined as void;
      const send = vi.spyOn(mock, "applyOps").mockImplementationOnce((...args) => {
        const made = real(...args);
        return new Promise((done, failed) => { answer = () => void made.then(done, failed); });
      });
      return { send, answer: () => answer() };
    };
    const leave = async (send: ReturnType<typeof slow>["send"]) => {
      void actions.edit("d_letter", [write("b_date", "one")]);
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
      void actions.edit("d_letter", [write("b_date", "bold")], { step: true });
      const last = actions.edit("d_letter", [write("b_date", "bold two")]);
      window.dispatchEvent(new Event("pagehide"));
      return last;
    };

    it("sends the rest at once, and goes on well if it comes back", async () => {
      const { send, answer } = slow();
      const last = leave(send);
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
      expect(send.mock.calls.map(([, base]) => base)).toEqual([3, 4]);
      // Words given after that leave too.
      void actions.edit("d_letter", [write("b_hello", "last words")]);
      expect(send.mock.calls.map(([, base]) => base)).toEqual([3, 4, 5]);
      window.dispatchEvent(new Event("pageshow"));
      expect(words(letter(), "b_date")).toBe("bold two");
      answer();
      await last;
      expect([words(letter(), "b_date"), words(letter(), "b_hello")]).toEqual(["bold two", "last words"]);
      expect(letter().revision).toBe(6);
      expect(send).toHaveBeenCalledTimes(3);
    });

    it("sends the rest again when it was refused", async () => {
      const { send, answer } = slow();
      send.mockRejectedValueOnce(new ClientError("offline", { en: "off", fr: "off" }));
      const last = leave(send);
      await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
      window.dispatchEvent(new Event("pageshow"));
      answer();
      await last;
      expect(words(await mock.doc("d_letter"), "b_date")).toBe("bold two");
    });
  });

  it("goes back to the gateway's document when the change is refused", async () => {
    vi.spyOn(mock, "applyOps").mockRejectedValue(new ClientError("not_allowed", { en: "no", fr: "non" }));
    const before = words(letter(), "b_date");
    await expect(actions.edit("d_letter", [write("b_date", "x")])).rejects.toMatchObject({ code: "not_allowed" });
    expect(words(letter(), "b_date")).toBe(before);
  });

  it("ignores a revision it knows and keeps the same content", async () => {
    const held = letter();
    mock.emit({ type: "doc", sessionId: "s_letter", doc: structuredClone(held), by: { deviceId: "x", author: "user" } });
    expect(letter()).toBe(held);
  });

  const onDisk = ({ unwritten: _, ...doc }: CanvasDoc): CanvasDoc => structuredClone(doc);
  const told = (doc: CanvasDoc) => mock.emit({ type: "doc", sessionId: "s_letter", doc, by: { deviceId: "x", author: "user" } });

  it("knows when the disk refuses the last changes, and when it has taken them, at the same revision", () => {
    const held = letter();
    told({ ...structuredClone(held), unwritten: true });
    expect(letter().unwritten).toBe(true);
    expect(letter().content).toBe(held.content);
    told(onDisk(letter()));
    expect(letter().unwritten).toBeUndefined();
  });

  it("hears that a change is on the disk before the answer to that change", async () => {
    const real = mock.applyOps.bind(mock);
    vi.spyOn(mock, "applyOps").mockImplementation(async (...args) => {
      const silent = vi.spyOn(mock, "emit").mockImplementation(() => {});
      const doc = { ...structuredClone(await real(...args)), unwritten: true as const };
      silent.mockRestore();
      told(doc);
      told(onDisk(doc));
      told(doc);
      return doc;
    });
    const typed = await actions.edit("d_letter", [write("b_date", "typed")]);
    expect([typed.unwritten, letter().unwritten, words(letter(), "b_date")]).toEqual([undefined, undefined, "typed"]);
  });

  it("undoes after what was just typed has landed", async () => {
    const before = words(letter(), "b_date");
    void actions.edit("d_letter", [write("b_date", "typed")]);
    await actions.undo("d_letter");
    expect(words(letter(), "b_date")).toBe(before);
    expect(letter().canRedo).toBe(true);
  });

  it("knows a step as the last one until something else is written, here or elsewhere", async () => {
    const over = vi.fn();
    const made = await actions.edit("d_letter", [write("b_date", "all replaced")], { step: true });
    expect(untilChanged(made, over)).toBe(true);
    mock.emit({ type: "doc", sessionId: "s_letter", doc: structuredClone(letter()), by: { deviceId: "x", author: "user" } });
    await mock.save("d_letter", { mode: "copy" } as never).catch(() => undefined);
    expect(over).not.toHaveBeenCalled();
    void actions.edit("d_letter", [write("b_date", "typed after")]);
    expect(over).toHaveBeenCalledTimes(1);
  });

  it("does not take what was typed before a step landed for the step", async () => {
    const step = actions.edit("d_letter", [write("b_date", "all replaced")], { step: true });
    void actions.edit("d_letter", [write("b_intro", "typed meanwhile")]);
    expect(untilChanged(await step, vi.fn())).toBe(false);
  });
});

describe("proposals", () => {
  it("accepts one, refuses the others", async () => {
    await actions.settle("d_letter", "cs_letter", { accept: ["c3"], reject: ["c1"] });
    expect(words(letter(), "b_noise")).toBe("(gone)");
    expect(getState().changeSets.d_letter[0].changes.map((c) => c.status)).toEqual(["rejected", "pending", "accepted", "pending"]);
  });

  it("marks a proposal stale when its place was changed by hand", async () => {
    await actions.edit("d_letter", [{ ...write("b_intro", "x"), block: { ...blockOf("b_intro"), id: "b_intro" } } as DocOp]);
    expect(getState().changeSets.d_letter[0].changes[0].status).toBe("stale");
  });
});

describe("words", () => {
  const last = () => getState().details.s_letter.messages.at(-1)!;

  it("streams an answer, then its proposals", async () => {
    await actions.send("s_letter", { text: "Shorter, please" });
    await vi.waitFor(() => expect(last().status).toBe("done"));
    expect(last().text).toContain("I propose 2 changes");
    expect(last().changeSetId).toBeTruthy();
    expect(getState().details.s_letter.messages.filter((m) => m.text === "Shorter, please")).toHaveLength(1);
    expect(getState().changeSets.d_letter).toHaveLength(2);
  });

  it("drops words it has, and reads again after a hole", async () => {
    const message = { ...last(), id: "m_x", text: "", status: "streaming" as const };
    mock.emit({ type: "message", message });
    const delta = (offset: number, text: string) => mock.emit({ type: "delta", sessionId: "s_letter", messageId: "m_x", offset, text });
    delta(0, "Hello");
    delta(0, "Hello");
    delta(3, "lo you");
    await vi.waitFor(() => expect(last().text).toBe("Hello you"));
    const read = vi.spyOn(mock, "session");
    delta(40, "far");
    delta(43, "ther");
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  });

  it("draws again only the message that moves", async () => {
    const drawn: string[] = [];
    const One = ({ id }: { id: string }) => {
      drawn.push(id);
      return <p>{useMessage("s_letter", id)?.text}</p>;
    };
    const Thread = () => <>{useMessageIds("s_letter").map((id) => <One key={id} id={id} />)}</>;
    render(<Thread />);
    drawn.length = 0;
    const message = { ...last(), text: "changed" };
    act(() => mock.emit({ type: "message", message }));
    expect(drawn).toEqual([message.id]);
  });
});

describe("places", () => {
  it("puts a setting at once and takes it back when it is refused", async () => {
    vi.spyOn(mock, "patchSettings").mockRejectedValue(new ClientError("internal", { en: "no", fr: "non" }));
    const work = actions.patchSettings({ textSize: "large" });
    expect(getState().app?.settings.textSize).toBe("large");
    await expect(work).rejects.toBeInstanceOf(ClientError);
    expect(getState().app?.settings.textSize).toBe("normal");
  });

  it("a late reply never takes back a newer choice", async () => {
    const held = getState().app!.settings;
    const answers: Array<(value: typeof held) => void> = [];
    const send = vi.spyOn(mock, "patchSettings").mockImplementation(() => new Promise((done) => answers.push(done)));
    const first = actions.patchSettings({ textSize: "large" });
    const second = actions.patchSettings({ theme: "dark" });
    const third = actions.patchSettings({ textSize: "larger" });
    const seen = () => { const { textSize, theme } = getState().app!.settings; return [textSize, theme]; };
    expect(seen()).toEqual(["larger", "dark"]);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    act(() => mock.emit({ type: "settings", settings: { ...held, textSize: "large" } }));
    expect(seen()).toEqual(["larger", "dark"]);
    answers[0]({ ...held, textSize: "large" });
    await first;
    expect(seen()).toEqual(["larger", "dark"]);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]({ ...held, textSize: "large", theme: "dark" });
    await second;
    expect(seen()).toEqual(["larger", "dark"]);
    await vi.waitFor(() => expect(answers).toHaveLength(3));
    answers[2]({ ...held, textSize: "larger", theme: "dark" });
    await third;
    expect(seen()).toEqual(["larger", "dark"]);
    expect(send.mock.calls.map(([values]) => values)).toEqual([{ textSize: "large" }, { theme: "dark" }, { textSize: "larger" }]);
  });

  it("a refused choice goes alone: the one made after it stays", async () => {
    const held = getState().app!.settings;
    vi.spyOn(mock, "patchSettings")
      .mockRejectedValueOnce(new ClientError("internal", { en: "no", fr: "non" }))
      .mockResolvedValueOnce({ ...held, theme: "dark" });
    const refused = actions.patchSettings({ textSize: "large" });
    const kept = actions.patchSettings({ theme: "dark" });
    await expect(refused).rejects.toBeInstanceOf(ClientError);
    expect(getState().app?.settings).toMatchObject({ textSize: held.textSize, theme: "dark" });
    await kept;
    expect(getState().app?.settings).toMatchObject({ textSize: held.textSize, theme: "dark" });
  });

  it("a deleted conversation leaves every list", async () => {
    const Title = () => <p>{useSession("s_letter")?.title ?? "none"}</p>;
    render(<Title />);
    await act(() => client().deleteSession("s_letter"));
    expect(screen.getByText("none")).toBeTruthy();
    expect(getState().app?.sessions.some((one) => one.id === "s_letter")).toBe(false);
  });

  it("follows connections, plugins and devices", async () => {
    await client().disconnect("google_workspace");
    await client().acceptPlugin("invoice-reader");
    await client().decideDevice("dev_phone", false);
    const { app } = getState();
    expect(app?.connectors[0].state).toBe("off");
    expect(app?.plugins.find((one) => one.id === "invoice-reader")?.state).toBe("ready");
    expect(app?.devices.some((one) => one.id === "dev_phone")).toBe(false);
  });
});

describe("an answer read after the event that came later", () => {
  const plugin = () => getState().app!.plugins[0];

  it("changes nothing", async () => {
    const was = plugin();
    vi.spyOn(mock, "patchPlugin").mockImplementation(async () => {
      mock.emit({ type: "plugin", plugin: { ...was, enabled: true } });
      return { ...was, enabled: false };
    });
    await client().patchPlugin(was.id, { enabled: true });
    expect(plugin().enabled).toBe(true);
  });

  it("does not bring back what was removed", async () => {
    const was = plugin();
    vi.spyOn(mock, "patchPlugin").mockImplementation(async () => {
      mock.emit({ type: "plugin_deleted", pluginId: was.id });
      return was;
    });
    await client().patchPlugin(was.id, { enabled: true });
    expect(getState().app!.plugins.some((one) => one.id === was.id)).toBe(false);
  });

  it("is kept when nothing else came", async () => {
    const was = plugin();
    vi.spyOn(mock, "patchPlugin").mockResolvedValue({ ...was, enabled: false });
    await client().patchPlugin(was.id, { enabled: true });
    expect(plugin().enabled).toBe(false);
  });
});
