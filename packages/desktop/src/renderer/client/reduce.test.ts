import { describe, expect, it } from "vitest";
import type { Device } from "@cocoon/shared";
import { reduce } from "./reduce.js";
import type { StoreState } from "./state.js";

const nothing = { sessionId: "", docId: null, canEdit: false, canApprove: false };
const allowed = { sessionId: "s_1", docId: null, canEdit: true, canApprove: false };
const phone = { id: "dev_me", kind: "phone", status: "connected", scope: allowed } as Device;
const state = { app: { devices: [], me: { deviceId: "dev_me", kind: "phone", scope: nothing } } } as unknown as StoreState;

describe("a device event", () => {
  it("gives this phone what it was allowed, and changes nothing for another", () => {
    expect(reduce(state, { type: "device", device: phone }).app?.me.scope).toEqual(allowed);
    expect(reduce(state, { type: "device", device: { ...phone, id: "dev_other" } }).app?.me.scope).toEqual(nothing);
  });
});
