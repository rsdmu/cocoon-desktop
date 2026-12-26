import { useState } from "react";
import type { Device, WordStatus } from "@cocoon/shared";
import { Button, Segment, Toasts } from "@cocoon/kit";
import { client, useStore } from "../../client/store.js";
import { putApp, putDevice } from "../../client/reduce.js";
import { getState, update } from "../../client/state.js";
import { DeviceRequests, DevicesPage, PairDialog } from "../../app/devices/Devices.js";

/** `&word=off|untrusted|ready|on|missing|unsupported` and `&open=pair|ask` start on one state. */
const query = new URLSearchParams(location.search);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();
const places: Record<string, Partial<WordStatus>> = {
  unsupported: { platformSupported: false },
  missing: { wordInstalled: false },
  off: {},
  untrusted: { addinInstalled: true, certificate: "created" },
  ready: { addinInstalled: true, certificate: "trusted" },
  on: { addinInstalled: true, certificate: "trusted", connected: true },
};
let word: WordStatus;
const setWord = (place: string) => {
  word = { wordInstalled: true, addinInstalled: false, certificate: "missing", connected: false, manifestPath: null, platformSupported: true, ...places[place] };
};
setWord(query.get("word") ?? "off");

const device = (values: Partial<Device>): Device => ({
  id: `d${Math.random()}`, kind: "phone", name: "Phone", status: "connected", code: "4712",
  scope: { sessionId: null, docId: null, canEdit: true, canApprove: false },
  createdAt: ago(0), lastSeenAt: ago(0), expiresAt: null, ...values,
});
const first = () => getState().app!.sessions[0];
const phone = (values: Partial<Device> = {}) =>
  device({ name: "iPhone de Maya", scope: { sessionId: first()?.id ?? null, docId: first()?.activeDocId ?? null, canEdit: true, canApprove: false }, expiresAt: new Date(Date.now() + 11 * 3600000).toISOString(), ...values });
const put = (one: Device) => update((state) => putDevice(state, one));

/** Looks like a code, reads as nothing. */
const qr = Array.from({ length: 33 }, (_, y) => Array.from({ length: 33 }, (_, x) => {
  for (const [cx, cy] of [[3, 3], [29, 3], [3, 29]]) {
    const far = Math.max(Math.abs(x - cx), Math.abs(y - cy));
    if (far <= 4) return far === 3 || far <= 1;
  }
  return (x * 7 + y * 13 + x * y) % 5 < 2;
}));

Object.assign(client(), {
  word: async () => word,
  installWord: async (trust: boolean) => {
    await new Promise((done) => setTimeout(done, 900));
    setWord(trust ? "ready" : "untrusted");
    return word;
  },
  removeWord: async () => {
    setWord("off");
    return word;
  },
  endPairing: async () => undefined,
  pairPhone: async () => ({
    url: "https://192.168.1.24:47612/#k=7vQ2mXc9TfLw4KzR8nBd", qr,
    expiresAt: new Date(Date.now() + Number(query.get("left") ?? 300) * 1000).toISOString(),
    fingerprint: "3fa91c07e2b45d886a10ffce4b7793d2015e6c8ab94d3372f0a8c61be59d4407",
  }),
  decideDevice: async (id: string, approved: boolean) => {
    const next = { ...getState().app!.devices.find((one) => one.id === id)!, status: approved ? ("connected" as const) : ("revoked" as const) };
    put(next);
    return next;
  },
  revokeDevice: async (id: string) => update((state) => putApp(state, { devices: state.app!.devices.filter((one) => one.id !== id) })),
});
if (query.get("empty") === null) {
  update((state) => putApp(state, { devices: [
    device({ id: state.app!.me.deviceId, kind: "desktop", name: "Cocoon", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } }),
    phone({ status: "offline", lastSeenAt: ago(42) }),
    device({ kind: "browser", name: "Chrome", status: "connected", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } }),
  ] }));
} else update((state) => putApp(state, { devices: [], sessions: [] }));
if (query.get("open") === "ask") put(phone({ status: "waiting" }));
if (query.get("open") === "word") put(device({ kind: "word", name: "Microsoft Word", status: "waiting", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } }));

export default function DevicesArea() {
  const [pair, setPair] = useState(query.get("open") === "pair");
  const [place, setPlace] = useState(query.get("word") ?? "off");
  const sessionId = useStore((s) => s.app?.sessions[0]?.id);
  return (
    <>
      {query.get("bare") === null && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: 8 }}>
          <Segment label="Word" value={place} onChange={(id) => { setWord(id); setPlace(id); }} items={Object.keys(places).map((id) => ({ id, label: id }))} />
          <Button onPress={() => setPair(true)}>Pair</Button>
          <Button onPress={() => put(phone({ status: "waiting" }))}>Phone asks</Button>
          <Button onPress={() => put(device({ kind: "word", name: "Microsoft Word", status: "waiting" }))}>Word asks</Button>
        </div>
      )}
      <DevicesPage key={place} />
      {sessionId && <PairDialog open={pair} onClose={() => setPair(false)} sessionId={sessionId} />}
      <DeviceRequests />
      <Toasts />
    </>
  );
}
