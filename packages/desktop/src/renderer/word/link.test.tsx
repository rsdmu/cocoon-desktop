import { waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Block, CanvasDoc, Change, ChangeSet } from "@cocoon/shared";
import { MockClient } from "../client/mock/client.js";
import { ClientError, type CocoonClient } from "../client/types.js";
import { createLink } from "./link.js";
import { paneClient } from "./paneClient.js";
import { signIn, type SignIn, type SignInDeps } from "./signIn.js";
import { p, type FakeItem } from "./testing/fakeWord.js";
import { bridgeOf, change, memorySession, para } from "./testing/tools.js";

const refusal = (code: ClientError["code"]) => new ClientError(code, { en: code, fr: code });
const textOf = (blocks: Block[]) => blocks.map((one) => ("runs" in one ? one.runs[0].text : ""));

describe("signing in", () => {
  const make = (methods: Partial<CocoonClient>) => methods as SignInDeps["client"];

  it("waits for Cocoon, shows the code, keeps the token", async () => {
    const seen: SignIn[] = [];
    const session = memorySession();
    const ask = vi.fn().mockRejectedValueOnce(refusal("offline")).mockResolvedValue({ id: "a", secret: "s", code: "4712" });
    const askState = vi.fn().mockResolvedValueOnce({ status: "waiting" }).mockResolvedValue({ status: "accepted", token: "tok" });
    signIn({ client: make({ ask, askState }), session, everyMs: 1, retryMs: 1 }, (state) => seen.push(state));
    await waitFor(() => expect(seen.map((one) => one.step)).toEqual(["closed", "code", "in"]));
    expect(session.token()).toBe("tok");
  });

  it("asks again when the token was revoked or the question lapsed, and stops at a no", async () => {
    const seen: SignIn[] = [];
    const session = memorySession("old");
    const state = vi.fn().mockRejectedValue(refusal("not_signed_in"));
    const ask = vi.fn().mockResolvedValue({ id: "a", secret: "s", code: "1111" });
    const askState = vi.fn().mockRejectedValueOnce(refusal("not_found")).mockResolvedValue({ status: "refused" });
    signIn({ client: make({ state, ask, askState }), session, everyMs: 1, retryMs: 1 }, (one) => seen.push(one));
    await waitFor(() => expect(seen.at(-1)?.step).toBe("refused"));
    expect(ask).toHaveBeenCalledTimes(2);
    expect(session.token()).toBeNull();
  });
});

describe("the link", () => {
  async function linked(items: FakeItem[], make: (ids: string[]) => Change[]) {
    const { fake, bridge } = bridgeOf(items);
    /** What the gateway was told, in order. */
    const told: string[] = [];
    let set: ChangeSet | undefined;
    const base = {
      session: vi.fn().mockRejectedValue(refusal("not_found")),
      createSession: vi.fn(async () => ({ id: "s_1", docs: [] })),
      sendWordDoc: vi.fn(async ({ blocks }: { blocks: Block[] }) => {
        told.push(`doc: ${textOf(blocks).join(" / ")}`);
        return { id: "d_1", content: { kind: "text", blocks } } as unknown as CanvasDoc;
      }),
      settle: vi.fn(async () => {
        told.push("settle");
        return { doc: {}, changeSet: set };
      }),
    };
    const onMissed = vi.fn();
    const link = createLink({
      bridge, client: base as unknown as CocoonClient, untitled: "Document", changeSet: () => set, onMissed, onSelection: vi.fn(),
      savedSession: () => "s_gone", saveSession: (id) => fake.office.context.document.settings.set("id", id),
    });
    const settle = base.settle as unknown as CocoonClient["settle"];
    await link.start();
    const { blocks } = await bridge.read("");
    set = { id: "cs", docId: "d_1", sessionId: "s_1", messageId: "m", baseRevision: 1, summary: "", createdAt: "", changes: make(blocks.map((one) => one.id)) };
    return { fake, link, base, settle, told, onMissed, set };
  }

  it("does what still fits, keeps the rest with its reason", async () => {
    const { fake, link, base, settle, set } = await linked([p("Hello you"), p("Bye")], (ids) => [
      change({ op: "replace_block", blockId: ids[0], block: para("x", "Hello all") }, "Hello you", "Hello all"),
      change({ op: "delete_block", blockId: ids[1] }, "Not what it says"),
    ]);
    expect(fake.settings.id).toBe("s_1");
    await link.settle("d_1", "cs", { accept: "all" }, settle);
    expect(fake.texts()).toEqual(["Hello all", "Bye"]);
    expect(base.settle).toHaveBeenCalledWith("d_1", "cs", { accept: [set.changes[0].id] });
    expect(link.state.get().problems).toEqual({ [set.changes[1].id]: "changed" });
    link.stop();
  });

  it("writes in Word, then settles, then sends: a sync asked meanwhile waits", async () => {
    const { fake, link, base, settle, told } = await linked([p("One")], (ids) => [change({ op: "replace_block", blockId: ids[0], block: para("x", "Uno") }, "One", "Uno")]);
    base.settle.mockImplementationOnce(async () => {
      expect(fake.texts()).toEqual(["Uno"]);
      await new Promise((resolve) => setTimeout(resolve, 20));
      told.push("settle");
      return { doc: {}, changeSet: undefined };
    });
    fake.type((fake.doc.items[0] as { id: string }).id, "One");
    const accepting = link.settle("d_1", "cs", { accept: "all" }, settle);
    const meanwhile = link.sync();
    await Promise.all([accepting, meanwhile]);
    await link.sync();
    expect(told).toEqual(["doc: One", "settle", "doc: Uno"]);
    link.stop();
  });

  it("waits for a document already on its way before it writes", async () => {
    const { fake, link, base, settle, told } = await linked([p("One"), p("Two")], (ids) => [change({ op: "replace_block", blockId: ids[0], block: para("x", "Uno") }, "One", "Uno")]);
    let arrive = () => {};
    base.sendWordDoc.mockImplementationOnce(({ blocks }) => new Promise((resolve) => {
      arrive = () => {
        told.push(`doc: ${textOf(blocks).join(" / ")}`);
        resolve({ id: "d_1", content: { kind: "text", blocks } } as unknown as CanvasDoc);
      };
    }));
    fake.type((fake.doc.items[1] as { id: string }).id, "Deux");
    const sending = link.sync();
    await waitFor(() => expect(base.sendWordDoc).toHaveBeenCalledTimes(2));
    const accepting = link.settle("d_1", "cs", { accept: "all" }, settle);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fake.texts()[0]).toBe("One");
    arrive();
    await Promise.all([sending, accepting]);
    await link.sync();
    expect(told).toEqual(["doc: One / Two", "doc: One / Deux", "settle", "doc: Uno / Deux"]);
    link.stop();
  });

  it("never writes twice what Cocoon did not hear", async () => {
    const { fake, link, base, settle } = await linked([p("One")], (ids) => [change({ op: "insert_block", afterId: ids[0], block: para("n", "Two") }, "", "Two")]);
    base.settle.mockRejectedValueOnce(refusal("offline"));
    await expect(link.settle("d_1", "cs", { accept: "all" }, settle)).rejects.toMatchObject({ code: "offline" });
    await link.settle("d_1", "cs", { accept: "all" }, settle);
    expect(fake.texts()).toEqual(["One", "Two"]);
    link.stop();
  });

  it("keeps the proposal when Word refuses", async () => {
    const { fake, link, base, settle } = await linked([p("One")], (ids) => [change({ op: "delete_block", blockId: ids[0] }, "One")]);
    fake.fail();
    await expect(link.settle("d_1", "cs", { accept: "all" }, settle)).rejects.toBeInstanceOf(ClientError);
    expect(base.settle).not.toHaveBeenCalled();
    expect(fake.texts()).toEqual(["One"]);
    link.stop();
  });

  it("follows a yes given in the window of Cocoon, and says when it could not", async () => {
    const { fake, link, set, onMissed } = await linked([p("One"), p("Two")], (ids) => [
      change({ op: "replace_block", blockId: ids[0], block: para("x", "Uno") }, "One", "Uno"),
      change({ op: "delete_block", blockId: ids[1] }, "Something else"),
    ]);
    await link.follow({ ...set, changes: set.changes.map((one) => ({ ...one, status: "accepted" })) });
    expect(fake.texts()).toEqual(["Uno", "Two"]);
    expect(onMissed).toHaveBeenCalledOnce();
    link.stop();
  });
});

describe("paneClient", () => {
  it("adds the document to a message, keeps Word's language until one is chosen", async () => {
    const mock = new MockClient("en", "full", {}, 0);
    const send = vi.spyOn(mock, "send").mockRejectedValue(refusal("busy"));
    const app = await mock.state();
    const state = vi.spyOn(mock, "state");
    const pane = paneClient(mock, { locale: "fr", beforeSend: async () => "d_9", settle: vi.fn(), onChanges: vi.fn() });
    await expect(pane.send("s", { text: "Hi" })).rejects.toThrow();
    expect(send).toHaveBeenCalledWith("s", { text: "Hi", docId: "d_9" });
    for (const [onboarded, locale] of [[true, "en"], [false, "fr"]] as const) {
      state.mockResolvedValueOnce({ ...app, settings: { ...app.settings, onboarded } });
      expect((await pane.state()).settings.locale).toBe(locale);
    }
  });
});
