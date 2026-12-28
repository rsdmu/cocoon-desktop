import type { ClientKind } from "./workspace.js";

export interface DeviceScope {
  /** Null: every conversation (Word pane and this computer's browser). A phone has one. */
  sessionId: string | null;
  docId: string | null;
  canEdit: boolean;
  /** Always false for a phone: the last word stays on the computer. */
  canApprove: boolean;
  /** Of a phone: its yes was given when a phone could use the memory. One paired before has none of it until it is paired again. */
  memory?: true;
}

export interface Device {
  id: string;
  kind: ClientKind;
  name: string;
  status: "waiting" | "connected" | "offline" | "revoked";
  /** The same four digits on both screens. */
  code: string;
  /** What it may reach now: nothing while it waits. */
  scope: DeviceScope;
  /** While it waits: what it gets with a yes. Only shown, never checked. */
  asks?: DeviceScope;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string | null;
}

export interface PairingOffer {
  /** Opened by the phone's camera. The one-time key is after the `#`, never sent in a log. */
  url: string;
  /** Row by row, true is a dark cell. */
  qr: boolean[][];
  expiresAt: string;
  fingerprint: string;
}

export interface WordStatus {
  wordInstalled: boolean;
  addinInstalled: boolean;
  certificate: "missing" | "created" | "trusted";
  connected: boolean;
  manifestPath: string | null;
  platformSupported: boolean;
}
