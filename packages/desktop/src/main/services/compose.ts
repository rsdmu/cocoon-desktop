import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { GATEWAY } from "@cocoon/shared";
import { AdapterBridge } from "../adapterBridge.js";
import { LocalBackupManager } from "../localBackup.js";
import { ModelLifecycleService } from "../modelLifecycle.js";
import { PermissionStore } from "../permissions.js";
import {
  createApprovals,
  createBus,
  createConnectors,
  createDevices,
  createDocs,
  createEngine,
  createGateway,
  createMemory,
  createPlugins,
  createScriptedModel,
  createSessions,
  createSettings,
  createTls,
  createVault,
  createWord,
  GatewayError,
  pickLanAddress,
  type DocsPort,
  type Gateway,
  type HostPort,
  type KeyKeeper,
  type Services,
  type SystemPort,
} from "@cocoon/gateway";
import { createLocalModel } from "./localModel.js";
import { createFiles } from "./files/index.js";
import { createTidy } from "./files/tidy.js";
import { createGrants } from "./grants.js";
import { defaultSaveFolder, resolveGatewayPaths, type GatewayPaths } from "./paths.js";
import { contentStays } from "./removal.js";
import { createSystem } from "./system.js";
import { createVoice } from "./voice/index.js";

/**
 * Builds the services in the order they need each other, in four steps: what everything stands on,
 * the work, what reaches outside, the doors. Two services that need each other meet through `later`.
 */

const REVIEW_MS = 10 * 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ROOMY = 23 * 1024 ** 3;

// What Cocoon says can go to a file, on a disk that is full: without a listener, Node ends the program.
for (const out of [process.stdout, process.stderr]) out.on("error", () => undefined);

export interface ComposeInput {
  dataDir: string;
  /** The person chose the data folder: what they save goes there too, not in their documents. */
  ownDataDir?: boolean;
  resourcesPath?: string;
  host: HostPort;
  keeper: KeyKeeper;
  version: string;
  model?: "local" | "scripted";
  ports?: { port?: number; wordPort?: number; phonePort?: number };
  /** Who opens the address `start()` gives. */
  client?: { kind: "desktop" | "browser"; name: string };
  /** Tests give their own; else the paths are found. */
  paths?: Partial<Omit<GatewayPaths, "runtime">>;
}

export interface Composed {
  services: Services;
  start(): Promise<{ url: string }>;
  /** The address once more, with a new one-time key: a window opened again, a second browser. */
  address(): string;
  /** The computer is locked: no phone keeps a way in. */
  lock(): void;
  /** Some work is not on the disk, which refuses it. */
  unkept(): boolean;
  dispose(): Promise<void>;
}

/** Filled a little later: some services need each other. */
function later<T>(name: string): { get(): T; set(value: T): void } {
  let value: T | null = null;
  return {
    get() {
      if (value === null) throw new Error(`${name} is not ready yet.`);
      return value;
    },
    set(next) {
      value = next;
    },
  };
}

/** What everything stands on: events, sealed records, settings, the files the person allowed. */
function composeGround(input: ComposeInput) {
  const found = resolveGatewayPaths(input.dataDir, input.resourcesPath);
  const paths = { ...found, ...input.paths };
  const { dataDir, examplesDir } = paths.runtime;
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });

  const bus = createBus();
  const vault = createVault({ dir: path.join(dataDir, "vault"), keeper: input.keeper });
  const permissions = new PermissionStore(dataDir, [examplesDir]);
  const bridge = new AdapterBridge(paths.runtime);
  const saveFolder = defaultSaveFolder(input.ownDataDir ? dataDir : null);
  const settings = createSettings({ vault, bus, defaultSaveFolder: saveFolder });
  const grants = createGrants({ store: permissions, bus, settings, defaultSaveFolder: saveFolder });
  const backups = new LocalBackupManager(dataDir, vault);
  const files = createFiles({ bridge, grants, permissions, backups, settings, host: input.host, vault, dataDir });
  files.forgetRevoked();
  bus.on((event) => event.type === "grants" && files.forgetRevoked());
  return { paths, dataDir, bus, vault, permissions, bridge, settings, grants, backups, files };
}

type Ground = ReturnType<typeof composeGround>;

/** Conversations, their documents, and what waits for a yes. */
function composeWork({ vault, bus, settings, files, grants }: Ground, examplePath: SystemPort["examplePath"]) {
  const lateDocs = later<DocsPort>("docs");
  const sessions = createSessions({
    vault,
    bus,
    settings,
    docSummary(id) {
      try {
        const { title, content, origin, sourcePath, updatedAt, revision, savedRevision } = lateDocs.get().get(id);
        return { id, title, kind: content.kind, origin, sourcePath, updatedAt, unsaved: revision !== savedRevision };
      } catch {
        return null; // Closed since, or unreadable: the conversation goes on without it.
      }
    },
    dropDoc(id) {
      lateDocs.get().close(id, sessions.sessionOfDoc(id) ?? "");
    },
  });
  const approvals = createApprovals({ sessions, bus });
  const docs = createDocs({ vault, bus, files, grants, sessions, settings, examplePath });
  lateDocs.set(docs);
  return { sessions, approvals, docs, memory: createMemory({ vault, settings, sessions }) };
}

/** This computer: the assistant's files, facts, examples. */
function composeSystem(input: ComposeInput, ground: Ground, online: () => boolean): SystemPort {
  const { paths, dataDir, bridge, permissions, settings } = ground;
  const { modelsDir, manifestPath, binDir, cocoonRoot, examplesDir } = paths.runtime;
  const system = createSystem({
    lifecycle: new ModelLifecycleService({ dataDir, modelsDir, manifestPath, binDir, cocoonRoot }),
    bridge,
    permissions,
    examplesDir,
    version: input.version,
    settings,
    online,
  });
  if (input.model !== "scripted") return system;
  // The scripted assistant needs no files: screens must not ask for them.
  return { ...system, model: () => ({ ...system.model(), ready: true, installedModelPresent: true, runtimePresent: true, warningsEn: [], warningsFr: [] }) };
}

/** Phones and Word, each behind a listener of the gateway that opens only when needed. */
function composeDoors(input: ComposeInput, { vault, bus, dataDir, paths }: Ground, gateway: () => Gateway, wordPort: number) {
  const tls = createTls({ vault });
  const devices = createDevices({
    vault,
    bus,
    phone: {
      async open() {
        const host = pickLanAddress();
        if (!host) {
          throw new GatewayError("offline", {
            en: "Connect this computer to the same Wi-Fi as the phone.",
            fr: "Connectez cet ordinateur au même Wi-Fi que le téléphone.",
          });
        }
        const { port } = await gateway().startPhone(host);
        return { host, port, fingerprint: tls.forNetwork([host]).fingerprint };
      },
      close: () => gateway().stopPhone(),
    },
  });
  const word = createWord({
    tls,
    dataDir,
    assetsDir: paths.assetsDir,
    wordPort,
    isConnected: () => devices.list().some((device) => device.kind === "word" && device.status === "connected"),
    listener: { start: () => gateway().startWord(), stop: () => gateway().stopWord() },
  });
  return { tls, devices, word };
}

export function compose(input: ComposeInput): Composed {
  const { host, version, client = { kind: "browser", name: "Cocoon" } } = input;
  const ports = { ...GATEWAY, ...input.ports };
  const lateSystem = later<SystemPort>("system");
  const lateGateway = later<Gateway>("gateway");

  const ground = composeGround(input);
  const { bus, vault, settings, grants, files, bridge, dataDir, paths } = ground;
  const work = composeWork(ground, (id) => lateSystem.get().examplePath(id));
  const { sessions, approvals, docs, memory } = work;
  // After the documents: they leave the vault on the same events, and first.
  const copies = createTidy({ vault, bus, settings, backups: ground.backups, forget: files.forget });
  const getUpload: DocsPort["getUpload"] = (id) => docs.getUpload(id);

  const connectors = createConnectors({ vault, bus, host, approvals, settings });
  const plugins = createPlugins({ vault, bus, dataDir, bundledDir: paths.pluginsDir, getUpload });
  const system = composeSystem(input, ground, () => connectors.list().some((connector) => connector.state === "on"));
  lateSystem.set(system);
  const model = input.model === "scripted" ? createScriptedModel() : createLocalModel({ bridge });
  const engine = createEngine({ bus, sessions, docs, files, grants, model, approvals, connectors, plugins, settings, memory });
  const { tls, devices, word } = composeDoors(input, ground, lateGateway.get, ports.wordPort);

  const voice = createVoice({
    // In the folder of the models, which goes when Cocoon is removed.
    dir: path.join(dataDir, "models", "voice"), bus, vault, sessions, binDir: paths.runtime.binDir, manifestPath: paths.voiceManifest,
    // With 16 GB, the assistant and what writes a meeting do not stand side by side.
    onMeeting: () => void (os.totalmem() < ROOMY && bridge.rest()),
  });

  const services: Services = {
    bus, settings, grants, sessions, docs, files, memory, engine, approvals, connectors, plugins, devices, word, tls, system, voice, host, version,
  };
  const gateway = createGateway(services, { rendererDir: paths.rendererDir, ...ports });
  lateGateway.set(gateway);

  const stops = [system.onModel((_status, progress) => bus.emit({ type: "model", status: system.model(), progress }))];
  let port = 0;
  let disposing: Promise<void> | null = null;
  const address = () => `http://127.0.0.1:${port}/#k=${devices.issueKey(client.kind, client.name)}`;
  const sweep = () => {
    sessions.sweep();
    devices.sweep();
    copies.now();
  };

  return {
    services,
    address,
    lock: () => devices.lock(),

    async start() {
      contentStays(input.dataDir);
      sweep();
      const daily = setInterval(sweep, DAY_MS);
      daily.unref();
      stops.push(() => clearInterval(daily));
      const review = () => {
        try {
          memory.review();
        } catch (error) {
          console.error("[memory] the daily review could not be made", error);
        }
      };
      review();
      // A new day is seen within ten minutes. The review is code alone, and takes a few milliseconds.
      const reviews = setInterval(review, REVIEW_MS);
      reviews.unref();
      stops.push(() => clearInterval(reviews));
      port = (await gateway.start()).port;
      // Word and phones find their way again after a restart. A port taken since must not stop the rest.
      if (word.shouldListen()) await gateway.startWord().catch(() => undefined);
      await devices.resume().catch(() => undefined);
      return { url: address() };
    },

    unkept() {
      vault.flush();
      return vault.late();
    },
    dispose() {
      // No more requests, then what does the work, then the engine under it, then the last writes.
      disposing ??= (async () => {
        for (const stop of stops) stop();
        system.cancelModel();
        const steps: Array<() => unknown> = [
          () => gateway.stop(), () => engine.dispose(), () => approvals.dispose(), () => devices.dispose(), () => connectors.dispose(),
          () => plugins.dispose(), () => voice.dispose(), () => model.dispose(), () => bridge.close(), () => sessions.dispose(),
          () => copies.dispose(), () => vault.flush(),
        ];
        for (const step of steps) await Promise.resolve().then(step).catch(() => undefined);
      })();
      return disposing;
    },
  };
}
