import { describe, expect, it } from "vitest";
import type { Approval, Device, GatewayEvent, SessionDetail } from "@cocoon/shared";
import { putDetail, reduce } from "./reduce.js";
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

describe("a phone given one document", () => {
  const session = (activeDocId: string | null) => ({ id: "s_1", updatedAt: "", activeDocId, docs: [{ id: "d_1" }] }) as unknown as SessionDetail;
  const active = (docId: string | null) => {
    const held = { app: { sessions: [], me: { scope: { ...allowed, docId } } }, details: { s_1: session("d_1") }, docs: {}, changeSets: {} } as unknown as StoreState;
    return reduce(held, { type: "session", session: session(null) }).details.s_1.activeDocId;
  };
  it("stays on it when the computer opens another", () => {
    expect(active("d_1")).toBe("d_1");
    expect(active(null)).toBeNull();
  });
});

describe("an installation that failed", () => {
  const event = (phase: string | null, ready = false) => ({ type: "model", status: { ready }, progress: phase && { phase, operation: "install" } }) as unknown as GatewayEvent;
  const after = (...events: GatewayEvent[]) => events.reduce(reduce, { ...state, modelProgress: null }).modelProgress?.phase ?? null;
  it("stays said until one tries again, though the gateway falls silent at once", () => {
    expect(after(event("downloading"), event("error"), event(null))).toBe("error");
    expect(after(event("error"), event(null), event("checking"))).toBe("checking");
    expect(after(event("error"), event(null, true))).toBeNull();
    expect(after(event("cancelled"), event(null))).toBeNull();
  });
});

describe("an approval", () => {
  const at = (status: Approval["status"]) => ({ id: "a", sessionId: "s_1", status }) as Approval;
  const talk = (status: Approval["status"]) => ({ id: "s_1", messages: [], changeSets: [], approvals: [at(status)] }) as unknown as SessionDetail;
  const open = (status: Approval["status"]) => ({ app: { sessions: [], me: { scope: allowed } }, details: { s_1: talk(status) }, docs: {}, changeSets: {} }) as unknown as StoreState;
  const now = (state: StoreState) => state.details.s_1.approvals[0].status;

  it("goes forward only, whatever comes late", () => {
    expect(now(reduce(open("pending"), { type: "approval", approval: at("approved") }))).toBe("approved");
    expect(now(reduce(open("approved"), { type: "approval", approval: at("done") }))).toBe("done");
    expect(now(reduce(open("approved"), { type: "approval", approval: at("pending") }))).toBe("approved");
    for (const end of ["done", "failed", "denied", "expired"] as const) {
      for (const late of ["pending", "approved"] as const) {
        expect(now(reduce(open(end), { type: "approval", approval: at(late) }))).toBe(end);
        expect(now(putDetail(open(end), talk(late)))).toBe(end);
      }
    }
  });
});
