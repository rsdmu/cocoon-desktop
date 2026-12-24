import type { Block, Change, DocOp, HelloResult } from "@cocoon/shared";
import { createBridge } from "../bridge.js";
import { createFakeWord, type FakeItem, type FakeOptions } from "./fakeWord.js";

export const para = (id: string, text: string): Block => ({ id, type: "paragraph", runs: [{ text }], author: "cocoon" });

let count = 0;
export const change = (op: DocOp, before = "", after = ""): Change => ({ id: `c_${(count += 1)}`, op, before, after, status: "pending" });

export function bridgeOf(items: FakeItem[], options?: FakeOptions) {
  const fake = createFakeWord(items, options);
  return { fake, bridge: createBridge(fake.office, fake.word) };
}

/** The token of the pane, forgotten with the page. */
export function memorySession(token: string | null = null) {
  return {
    token: () => token,
    keep: (hello: Pick<HelloResult, "token">) => void (token = hello.token),
    forget: () => void (token = null),
  };
}
