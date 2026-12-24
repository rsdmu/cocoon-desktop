import {
  DEFAULT_SETTINGS,
  type AppState,
  type CanvasDoc,
  type Device,
  type GatewayEvent,
  type SessionDetail,
  type SessionSummary,
  type Settings,
} from "@cocoon/shared";
import type { Services } from "../ports.js";
import { notAllowed } from "./errors.js";

type Ports = Pick<Services, "devices" | "sessions">;

/** What one device may reach. `devices.allows` decides; this only finds what to ask it. */
export interface Guard {
  /** True for a phone: one conversation, sometimes one document. */
  readonly narrow: boolean;
  isAdmin(): boolean;
  admin(): void;
  approve(): void;
  session(sessionId: string, write?: boolean): void;
  doc(docId: string, write?: boolean): void;
  /** Starting or opening one more document: not for a device tied to a single one. */
  newDoc(sessionId: string): void;
  sees(sessionId: string, docId?: string): boolean;
}

export function createGuard(ports: Ports, device: Device): Guard {
  const { devices, sessions } = ports;
  const scope = device.scope;
  const narrow = scope.sessionId !== null || scope.docId !== null;
  const must = (allowed: boolean): void => {
    if (!allowed) throw notAllowed();
  };
  const isAdmin = (): boolean => !narrow && devices.allows(scope, { admin: true });
  return {
    narrow,
    isAdmin,
    admin: () => must(isAdmin()),
    approve: () => must(devices.allows(scope, { approve: true })),
    session: (sessionId, write = false) => must(devices.allows(scope, { sessionId, write })),
    doc(docId, write = false) {
      const sessionId = sessions.sessionOfDoc(docId);
      // A document of no conversation is not the phone's: say no rather than ask with a hole.
      if (sessionId === null) return must(!narrow && devices.allows(scope, { docId, write }));
      must(devices.allows(scope, { sessionId, docId, write }));
    },
    newDoc: (sessionId) => must(scope.docId === null && devices.allows(scope, { sessionId, write: true })),
    sees: (sessionId, docId) => devices.allows(scope, docId === undefined ? { sessionId } : { sessionId, docId }),
  };
}

export function sessionFor<T extends SessionSummary>(guard: Guard, session: T): T {
  if (!guard.narrow) return session;
  const docs = session.docs.filter((doc) => guard.sees(session.id, doc.id)).map((doc) => ({ ...doc, sourcePath: null }));
  const activeDocId = docs.some((doc) => doc.id === session.activeDocId) ? session.activeDocId : null;
  return { ...session, docs, activeDocId };
}

export function detailFor(guard: Guard, session: SessionDetail): SessionDetail {
  if (!guard.narrow) return session;
  return { ...sessionFor(guard, session), changeSets: session.changeSets.filter((set) => guard.sees(session.id, set.docId)) };
}

/** Paths of this computer say who the person is and how they file things: not for a phone. */
export function docFor(guard: Guard, doc: CanvasDoc): CanvasDoc {
  return guard.narrow ? { ...doc, sourcePath: null, savedPath: null } : doc;
}

/** How the page looks and speaks. The letterhead, the vocabulary and the folders say who the person is. */
export function settingsFor(guard: Guard, settings: Settings): Settings {
  if (guard.isAdmin()) return settings;
  const { locale, theme, textSize, tone, shortcuts } = settings;
  return { ...DEFAULT_SETTINGS, locale, theme, textSize, tone, shortcuts };
}

export function stateFor(guard: Guard, device: Device, state: AppState): AppState {
  if (guard.isAdmin()) return state;
  return {
    ...state,
    settings: settingsFor(guard, state.settings),
    sessions: state.sessions.filter((session) => guard.sees(session.id)).map((session) => sessionFor(guard, session)),
    connectors: [],
    plugins: [],
    devices: state.devices.filter((other) => other.id === device.id),
    grants: [],
    examples: [],
    host: { nativePicker: false, pdf: false, reveal: false },
  };
}

/** The event as this device may see it, or null. A new type of event stays on the computer until it is listed here. */
export function eventFor(guard: Guard, device: Device, event: GatewayEvent): GatewayEvent | null {
  if (guard.isAdmin()) return event;
  switch (event.type) {
    case "hello":
    case "ping":
    case "model":
      return event;
    case "settings":
      return { ...event, settings: settingsFor(guard, event.settings) };
    case "session":
      return guard.sees(event.session.id) ? { ...event, session: sessionFor(guard, event.session) } : null;
    case "session_deleted":
    case "delta":
    case "step":
      return guard.sees(event.sessionId) ? event : null;
    case "message":
      return guard.sees(event.message.sessionId) ? event : null;
    case "doc":
      return guard.sees(event.sessionId, event.doc.id) ? { ...event, doc: docFor(guard, event.doc) } : null;
    case "doc_closed":
      return guard.sees(event.sessionId, event.docId) ? event : null;
    case "changes":
      return guard.sees(event.sessionId, event.changeSet.docId) ? event : null;
    case "approval":
      return guard.sees(event.approval.sessionId) ? event : null;
    case "device":
      return event.device.id === device.id ? event : null;
    default:
      return null;
  }
}
