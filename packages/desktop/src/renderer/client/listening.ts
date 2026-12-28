import type { ModelReadinessStatus, Settings } from "@cocoon/shared";
import type { Choices } from "./choices.js";
import type { WordsInbox } from "./deltas.js";
import type { Edits } from "./edits/index.js";
import {
  dropDevice, dropDoc, dropPlugin, dropSession, putApp, putApproval, putChangeSet, putConnector, putDetail, putDevice, putMessage,
  putPlugin, putRecording, putSession,
} from "./reduce.js";
import { getState, update, type StoreState } from "./state.js";
import type { CocoonClient } from "./types.js";

type Method = (...args: never[]) => Promise<unknown>;

interface Parts { edits: Edits; words: WordsInbox; choices: Choices }

/**
 * The client, whose answers also enter the store: an area never has to put them there, and does not
 * depend on an event that may come later. `alive` says whether this store is still the one of the page.
 */
export function listening(raw: CocoonClient, { edits, words, choices }: Parts, alive: () => boolean): CocoonClient {
  const heard = Object.create(raw) as CocoonClient;
  const table = heard as unknown as Record<string, Method>;
  const source = raw as unknown as Record<string, Method>;
  /** `before` waits for what the person typed: a save or an undo must see it. */
  const wrap = <K extends keyof CocoonClient>(
    name: K,
    keep: (answer: Awaited<ReturnType<Extract<CocoonClient[K], Method>>>, args: Parameters<Extract<CocoonClient[K], Method>>) => void,
    before?: (args: Parameters<Extract<CocoonClient[K], Method>>) => Promise<void>,
  ): void => {
    table[name] = async (...args) => {
      if (before) await before(args as never);
      const answer = await source[name].apply(raw, args);
      if (alive()) keep(answer as never, args as never);
      return answer;
    };
  };
  /**
   * The answer says how it was when the request was treated. An event of the same thing may be read before it, by
   * another connection, and says what came after: then the answer changes nothing.
   */
  const wrapUnlessNewer = <K extends keyof CocoonClient, T extends Awaited<ReturnType<Extract<CocoonClient[K], Method>>>>(
    name: K, held: (state: StoreState, answer: T) => unknown, put: (state: StoreState, answer: T) => StoreState,
  ): void => {
    table[name] = async (...args) => {
      const before = getState();
      const answer = await source[name].apply(raw, args) as T;
      if (alive() && held(getState(), answer) === held(before, answer)) update((s) => put(s, answer));
      return answer;
    };
  };
  const drainDoc = ([docId]: readonly unknown[]) => edits.drain(docId as string);

  wrap("createSession", (detail) => update((s) => putDetail(s, detail)));
  wrap("session", (detail) => {
    // Words still waiting for a frame belong to the text held now, not to the one just read.
    words.flush();
    update((s) => putDetail(s, detail));
  });
  wrap("patchSession", (session) => update((s) => putSession(s, session)));
  wrap("deleteSession", (_, [id]) => update((s) => dropSession(s, id)));
  wrap("deleteAllSessions", () => update((s) => ({ ...putApp(s, { sessions: [] }), details: {}, docs: {}, changeSets: {}, recordings: {}, spoken: {} })));
  for (const name of ["undoRemembered", "answerOffer"] as const) wrap(name, (message) => update((s) => putMessage(s, message)));
  wrap("stop", (message) => update((s) => putMessage(s, message)));
  wrap("openDoc", (doc) => edits.receive(doc));
  wrap("doc", (doc) => edits.receive(doc));
  wrap("closeDoc", (_, [id]) => update((s) => dropDoc(s, id)), drainDoc);
  wrap("undo", (doc) => edits.receive(doc), drainDoc);
  wrap("redo", (doc) => edits.receive(doc), drainDoc);
  wrap("restore", (doc) => edits.receive(doc), drainDoc);
  wrap("download", () => undefined, drainDoc);
  wrap("history", () => undefined, drainDoc);
  wrap("save", ({ doc }) => edits.receive(doc), drainDoc);
  wrap("settle", ({ doc, changeSet }) => {
    edits.receive(doc);
    update((s) => putChangeSet(s, changeSet));
  }, drainDoc);
  wrap("sendWordDoc", (doc) => edits.receive(doc));
  wrap("decide", (approval) => update((s) => putApproval(s, approval)));
  wrap("pick", ({ grants }) => update((s) => putApp(s, { grants })));
  wrap("grantPath", (grant) => update((s) => putApp(s, { grants: [...(s.app?.grants ?? []).filter((g) => g.id !== grant.id), grant] })));
  wrap("revokeGrant", (_, [id]) => update((s) => putApp(s, { grants: (s.app?.grants ?? []).filter((g) => g.id !== id) })));
  wrap("connectors", (connectors) => update((s) => putApp(s, { connectors })));
  for (const name of ["setupConnector", "connect", "cancelConnect", "disconnect", "patchConnector"] as const) {
    wrapUnlessNewer(name, ({ app }, { id }) => app?.connectors.find((one) => one.id === id), putConnector);
  }
  wrap("plugins", (plugins) => update((s) => putApp(s, { plugins })));
  for (const name of ["installPlugin", "acceptPlugin", "patchPlugin"] as const) {
    wrapUnlessNewer(name, ({ app }, { id }) => app?.plugins.find((one) => one.id === id), putPlugin);
  }
  wrap("removePlugin", (_, [id]) => update((s) => dropPlugin(s, id)));
  wrap("devices", (devices) => update((s) => putApp(s, { devices })));
  wrapUnlessNewer("decideDevice", ({ app }, { id }) => app?.devices.find((one) => one.id === id), putDevice);
  wrap("revokeDevice", (_, [id]) => update((s) => dropDevice(s, id)));
  heard.resetSettings = (keys) => choices.make({}, () => raw.resetSettings(keys));
  for (const name of ["settings", "patchSettings"] as const) {
    wrap(name, (settings: Settings) => update((s) => putApp(s, { settings: choices.over(settings) })));
  }
  for (const name of ["model", "cancelModel", "rollbackModel"] as const) {
    wrapUnlessNewer(name, ({ app }) => app?.model, (s, model: ModelReadinessStatus) => putApp(s, { model }));
  }
  wrap("recordings", (recordings, [id]) => update((s) => ({ ...s, recordings: { ...s.recordings, [id]: recordings } })));
  for (const name of ["createRecording", "patchRecording", "sendSound", "deleteSound", "typeInRecording", "moveRecording"] as const) {
    wrapUnlessNewer(name, ({ recordings }, { id, sessionId }) => recordings[sessionId]?.find((one) => one.id === id), putRecording);
  }
  wrap("cancelVoice", (voice) => update((s) => putApp(s, { voice })));
  return heard;
}
