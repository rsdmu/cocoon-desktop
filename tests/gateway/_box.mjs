import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { load } from "./_dist.mjs";

const { createBus } = await load("gateway/bus.js");
const { createVault } = await load("gateway/vault.js");
const { createFileKeeper } = await load("gateway/keeper.js");
const { createSettings } = await load("gateway/settings.js");
const { createSessions } = await load("gateway/sessions.js");
const { createApprovals } = await load("gateway/approvals.js");
const { createDocs } = await load("gateway/docs.js");
const { GatewayError } = await load("gateway/ports.js");
const { createMemory } = await load("gateway/memory/store.js");
const { createEngine } = await load("gateway/engine/index.js");
const { createScriptedModel } = await load("gateway/engine/scripted.js");
const { checkApproval, parsePayload } = await load("gateway/connectors/approval.js");

export const root = fs.mkdtempSync(path.join(os.tmpdir(), "cocoon-engine-"));
after(() => fs.rmSync(root, { recursive: true, force: true }));

/** A gateway with everything but a real model, and the small documents its tests work on. */
export const device = { id: "dev", kind: "desktop", scope: { sessionId: null, docId: null, canEdit: true, canApprove: true } };
export const words = (text) => [{ text }];
export const p = (id, text) => ({ id, type: "paragraph", runs: words(text), author: "source" });
export const cite = (file, location, excerpt) => ({ sourcePath: `/ok/${file}`, fileName: file, location, excerpt });

/** A model that says what the test wants; it records what it was asked. */
export function saying(...answers) {
  const calls = [];
  return {
    calls,
    ready: () => true,
    async generate({ system, messages, signal, onDelta }) {
      const next = answers[Math.min(calls.length, answers.length - 1)];
      calls.push({ system, messages });
      const text = typeof next === "function" ? next({ system, messages }) : next;
      for (const bit of text.match(/[\s\S]{1,7}/g) ?? []) {
        signal.throwIfAborted();
        onDelta(bit);
        await new Promise((r) => setImmediate(r));
      }
      return text;
    },
    dispose: async () => undefined,
  };
}

let boxes = 0;
export function setup({ model = createScriptedModel({ wordMs: 0 }), texts = {}, opened = {}, found = [], left = 0, connectors = [], lost = [], tools = [], network = [], values = {}, allowed = "/ok", guidance = ["Say “client”, never “customer”."], memory, recordings } = {}) {
  const bus = createBus();
  const dir = path.join(root, `box${(boxes += 1)}`);
  fs.mkdirSync(dir, { recursive: true });
  const vault = createVault({ dir, keeper: createFileKeeper(dir) });
  const settings = createSettings({ vault, bus, defaultSaveFolder: dir });
  settings.patch(values);
  const grants = {
    list: () => [{ id: "g", path: allowed, kind: "directory", grantedAt: "", readOnly: false }],
    assert: (target) => {
      if (!target.startsWith(allowed)) throw new GatewayError("not_allowed", { en: "No access.", fr: "Pas d’accès." });
      return target;
    },
  };
  const files = {
    extract: async (target) => ({ text: texts[target], citations: [] }),
    open: async (target) => ({ title: target, warnings: [], sourcePath: target, sourceSha256: null, content: opened[target] }),
    searchFolders: async (query, folders, tell) => {
      const said = typeof left === "function" ? left() : left;
      const { files = said, unread = [] } = Object(said);
      if (files || unread.length) tell(files, unread);
      return typeof found === "function" ? found(query) : found;
    },
    render: async () => ({ bytes: Buffer.from("file"), mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", fileName: "Letter.docx", warnings: lost }),
  };
  let docs;
  const sessions = createSessions({
    vault, bus, settings,
    docSummary: (id) => {
      try {
        const d = docs.get(id);
        return { id, title: d.title, kind: d.content.kind, origin: d.origin, sourcePath: d.sourcePath, updatedAt: d.updatedAt, unsaved: false };
      } catch {
        return null;
      }
    },
    dropDoc: () => undefined,
  });
  docs = createDocs({ vault, bus, files, grants, sessions, settings, examplePath: () => "" });
  const approvals = createApprovals({ sessions, bus });
  const acted = [];
  const called = [];
  const connectorPort = {
    list: () => connectors,
    read: async () => ({ text: "From: marie@example.org\nSubject: Visit\n\nCan we meet on Friday?", citations: [] }),
    act: async (input) => {
      checkApproval(approvals.get(input.approvalId), false, input.connectorId, parsePayload(input.action, input.payload));
      acted.push(input);
      return { resultText: "ok" };
    },
  };
  const plugins = {
    list: () => [...new Set(tools.map((t) => t.pluginId))].map((id) => ({ id, manifest: { name: { en: id, fr: id }, permissions: { network } } })),
    tools: () => tools,
    guidance: () => guidance,
    command: (_p, id) => {
      if (id !== "brief") throw new GatewayError("not_found", { en: "x", fr: "x" });
      return { id, prompt: { en: "Write a letter about {{input}}", fr: "Rédigez une lettre sur {{input}}" } };
    },
    call: async (pluginId, name, args) => {
      called.push({ pluginId, name, args });
      return { text: "The rate is 4 %.", isError: false };
    },
  };
  // `memory: true`: the real one. A stand-in of a test says what it wants.
  const remembers = () => createMemory({ vault, bus, settings, sessions });
  if (memory === true) memory = remembers();
  const engine = createEngine({ bus, sessions, docs, files, grants, model, approvals, connectors: connectorPort, plugins, settings, ...(memory ? { memory } : {}), ...(recordings ? { recordings } : {}) });
  const events = [];
  bus.on((e) => events.push(e));
  const session = sessions.create({ origin: "desktop" });
  const ended = (id) =>
    new Promise((resolve) => {
      const off = bus.on((e) => {
        if (e.type !== "message" || e.message.id !== id || e.message.status === "streaming") return;
        off();
        resolve(e.message);
      });
    });
  /** Another conversation, or another device, than the usual one. */
  const talk = (sessionId, who = device) => async (text, more = {}) => ended(engine.send(sessionId, { text, ...more }, who).assistant.id);
  const ask = talk(session.id);
  const start = (content, title = "Work") => docs.start(session.id, { kind: content.kind, title, content });
  return { bus, settings, sessions, docs, files, approvals, engine, events, session, memory, remembers, vault, ask, talk, ended, start, acted, called, model };
}

/** A memory that gives these lines, and does nothing else. */
export const recalling = (about) => ({ about, open: () => "off", standing: () => [] });

export const next = (bus, test) => new Promise((resolve) => { const off = bus.on((e) => { if (test(e)) { off(); resolve(e); } }); });
export const letter = { kind: "text", blocks: [p("b_one", "Hello Marie. The meeting is on Monday. It will be very long. Please bring the report."), p("b_two", "The office is open."), p("b_three", "Thank you.")] };
export const budget = {
  kind: "sheet",
  sheets: [{ id: "sh1", name: "Budget", charts: [], rows: [["Item", "2025", "2026"], ["Rent", 1200, 1250], ["Food", 400, 420], ["Bus", 90, 95]].map((r) => r.map((value) => ({ value }))) }],
};
export const mail = (to = ["marie@example.org"]) => ({ kind: "email", email: { to, cc: [], subject: "Visit", blocks: [p("b_m", "See you on Friday.")] } });
export const google = (more = {}) => ({ id: "google_workspace", name: "Google Workspace", state: "on", readOnly: false, account: "me@example.org", capabilities: [{ id: "send_mail", access: "write", enabled: true }, { id: "upload_file", access: "write", enabled: true }], ...more });
