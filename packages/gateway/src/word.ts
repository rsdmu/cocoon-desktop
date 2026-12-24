import { execFile } from "node:child_process";
import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WordStatus } from "@cocoon/shared";
import { GatewayError, type TlsPort, type WordPort } from "./ports.js";

/** Names the add-in for Word on every computer, in every version. It must never change. */
export const WORD_ADDIN_ID = "7c1e5a94-3b0d-4f6e-9a27-c0c0011a4761";

const WEF_KEY = "HKCU\\SOFTWARE\\Microsoft\\Office\\16.0\\Wef\\Developer";
const APP_PATHS = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Winword.exe";
const QUICK = 20_000;
/** The system waits for the person's password or yes. */
const PATIENT = 300_000;

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Starts a program with its arguments as they are, never through a shell. */
export type Run = (command: string, args: string[], timeoutMs?: number) => Promise<RunResult>;

export interface WordDeps {
  tls: Pick<TlsPort, "forLocalhost">;
  dataDir: string;
  /** The folder that holds `word/manifest.xml`. */
  assetsDir: string;
  wordPort: number;
  isConnected: () => boolean;
  listener: { start(): Promise<void>; stop(): Promise<void> };
  run?: Run;
  home?: string;
  platform?: NodeJS.Platform;
  /** Where the Mac keeps its applications. */
  applicationDirs?: string[];
  systemRoot?: string;
}

export interface WordHost extends WordPort {
  /** The add-in was installed here: its listener must start with Cocoon. */
  shouldListen(): boolean;
}

const runProgram: Run = (command, args, timeoutMs = QUICK) =>
  new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true, encoding: "utf8" }, (error, stdout, stderr) => {
      const code = !error ? 0 : typeof error.code === "number" ? error.code : -1;
      resolve({ code, stdout, stderr });
    });
  });

/** How one system knows its add-ins and whom it trusts. */
interface Desk {
  wordInstalled(): Promise<boolean>;
  /** Where Word finds the add-in, or null when it is not there. */
  installedAt(): Promise<string | null>;
  addManifest(): Promise<void>;
  removeManifest(): Promise<void>;
  isTrusted(): Promise<boolean>;
  trust(): Promise<void>;
  untrust(): Promise<void>;
}

interface Places {
  dir: string;
  manifest: string;
  ca: string;
  caDer: string;
  leaf: string;
}

const isMissing = (error: unknown): boolean => {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR";
};

const readText = (file: string): string | null => {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
};

const hashOf = (pem: string, kind: "sha1" | "sha256"): string => {
  const certificate = new X509Certificate(pem);
  return (kind === "sha1" ? certificate.fingerprint : certificate.fingerprint256).replaceAll(":", "");
};

const readCa = (places: Places): string => {
  const pem = readText(places.ca);
  if (!pem) throw new GatewayError("internal", {
    en: "Certificate missing. Add Cocoon to Word again.",
    fr: "Certificat introuvable. Ajoutez de nouveau Cocoon à Word.",
  });
  return pem;
};

function macDesk(places: Places, run: Run, home: string, applicationDirs: string[]): Desk {
  const security = "/usr/bin/security";
  const keychain = path.join(home, "Library/Keychains/login.keychain-db");
  const container = path.join(home, "Library/Containers/com.microsoft.Word");
  const wef = path.join(container, "Data/Documents/wef");
  const target = path.join(wef, "cocoon.xml");

  return {
    async wordInstalled() {
      return applicationDirs.some((dir) => fs.existsSync(path.join(dir, "Microsoft Word.app")));
    },
    async installedAt() {
      try {
        fs.statSync(target);
        return target;
      } catch (error) {
        // macOS may close Word's folder to Cocoon: what Cocoon wrote there is then still there.
        return isMissing(error) ? null : target;
      }
    },
    async addManifest() {
      // Word makes its folder at its first start. A folder made by us would be refused by macOS.
      if (!fs.existsSync(container)) throw new GatewayError("not_found", {
        en: "Open Word once, then add Cocoon again.",
        fr: "Ouvrez Word une première fois, puis ajoutez de nouveau Cocoon.",
      });
      try {
        fs.mkdirSync(wef, { recursive: true });
        fs.copyFileSync(places.manifest, target);
      } catch {
        throw new GatewayError("not_allowed", {
          en: "This Mac blocked Word’s folder. Allow Cocoon in System Settings, Privacy & Security.",
          fr: "Ce Mac a bloqué le dossier de Word. Autorisez Cocoon dans Réglages Système, Confidentialité et sécurité.",
        });
      }
    },
    async removeManifest() {
      fs.rmSync(target, { force: true });
    },
    async isTrusted() {
      // The very question Word asks: is this server, on localhost, one this Mac trusts?
      const args = ["verify-cert", "-c", places.leaf, "-c", places.ca, "-p", "ssl", "-n", "localhost", "-L"];
      return (await run(security, args, QUICK)).code === 0;
    },
    async trust() {
      // For secure pages only: this authority can never vouch for a program or a mail.
      await run(security, ["add-trusted-cert", "-r", "trustRoot", "-p", "ssl", "-k", keychain, places.ca], PATIENT);
    },
    async untrust() {
      await run(security, ["delete-certificate", "-Z", hashOf(readCa(places), "sha256"), "-t", keychain], PATIENT);
    },
  };
}

function windowsDesk(places: Places, run: Run, systemRoot: string): Desk {
  // Full paths: a program of the same name elsewhere is never started.
  const reg = `${systemRoot}\\System32\\reg.exe`;
  const certutil = `${systemRoot}\\System32\\certutil.exe`;
  const hasAddin = async (): Promise<boolean> =>
    (await run(reg, ["query", WEF_KEY, "/v", WORD_ADDIN_ID], QUICK)).code === 0;

  return {
    async wordInstalled() {
      for (const hive of ["HKLM", "HKCU"]) {
        if ((await run(reg, ["query", `${hive}\\${APP_PATHS}`, "/ve"], QUICK)).code === 0) return true;
      }
      return false;
    },
    async installedAt() {
      return fs.existsSync(places.manifest) && (await hasAddin()) ? places.manifest : null;
    },
    async addManifest() {
      const args = ["add", WEF_KEY, "/v", WORD_ADDIN_ID, "/t", "REG_SZ", "/d", places.manifest, "/f"];
      if ((await run(reg, args, QUICK)).code !== 0) throw new GatewayError("not_allowed", {
        en: "Windows blocked Cocoon in Word. Ask your organization to allow add-ins.",
        fr: "Windows a bloqué Cocoon dans Word. Demandez à votre organisation d’autoriser les compléments.",
      });
    },
    async removeManifest() {
      if (!(await hasAddin())) return;
      if ((await run(reg, ["delete", WEF_KEY, "/v", WORD_ADDIN_ID, "/f"], QUICK)).code !== 0) {
        throw new GatewayError("not_allowed", {
          en: "Windows blocked the removal. Try again.",
          fr: "Windows a bloqué le retrait. Réessayez.",
        });
      }
    },
    async isTrusted() {
      const args = ["-user", "-verifystore", "Root", hashOf(readCa(places), "sha1")];
      return (await run(certutil, args, QUICK)).code === 0;
    },
    async trust() {
      await run(certutil, ["-user", "-addstore", "Root", places.caDer], PATIENT);
    },
    async untrust() {
      await run(certutil, ["-user", "-delstore", "Root", hashOf(readCa(places), "sha1")], PATIENT);
    },
  };
}

export function createWord(deps: WordDeps): WordHost {
  const home = deps.home ?? os.homedir();
  const platform = deps.platform ?? process.platform;
  const run = deps.run ?? runProgram;
  const dir = path.join(deps.dataDir, "word");
  const places: Places = {
    dir,
    manifest: path.join(dir, "cocoon.xml"),
    ca: path.join(dir, "ca.pem"),
    caDer: path.join(dir, "ca.cer"),
    leaf: path.join(dir, "localhost.pem"),
  };
  const desk =
    platform === "darwin"
      ? macDesk(places, run, home, deps.applicationDirs ?? ["/Applications", path.join(home, "Applications")])
      : platform === "win32"
        ? windowsDesk(places, run, deps.systemRoot ?? process.env.SystemRoot ?? "C:\\Windows")
        : null;

  // Our own copy says that the person installed the add-in. Without it, Word's folder is not
  // even looked at: macOS would ask the person why Cocoon reads another application's files.
  const wasInstalled = (): boolean => desk !== null && fs.existsSync(places.manifest);

  async function status(): Promise<WordStatus> {
    if (!desk) {
      return {
        wordInstalled: false,
        addinInstalled: false,
        certificate: "missing",
        connected: false,
        manifestPath: null,
        platformSupported: false,
      };
    }
    const manifestPath = wasInstalled() ? await desk.installedAt() : null;
    return {
      wordInstalled: await desk.wordInstalled(),
      addinInstalled: manifestPath !== null,
      certificate: await certificate(desk),
      connected: deps.isConnected(),
      manifestPath,
      platformSupported: true,
    };
  }

  async function certificate(on: Desk): Promise<WordStatus["certificate"]> {
    const ca = readText(places.ca);
    if (ca === null) return "missing";
    const live = deps.tls.forLocalhost();
    // Trust given to an authority that no longer signs our pages is worth nothing.
    if (live.ca !== ca) return "created";
    if (readText(places.leaf) !== live.cert) fs.writeFileSync(places.leaf, live.cert, { mode: 0o600 });
    return (await on.isTrusted()) ? "trusted" : "created";
  }

  /** Writes the public half of our certificates. The keys stay in the vault. */
  async function prepareCertificate(on: Desk): Promise<void> {
    const live = deps.tls.forLocalhost();
    const before = readText(places.ca);
    if (before !== null && before !== live.ca) await on.untrust();
    fs.writeFileSync(places.ca, live.ca, { mode: 0o600 });
    fs.writeFileSync(places.caDer, new X509Certificate(live.ca).raw, { mode: 0o600 });
    fs.writeFileSync(places.leaf, live.cert, { mode: 0o600 });
  }

  function writeManifest(): void {
    const template = fs.readFileSync(path.join(deps.assetsDir, "word", "manifest.xml"), "utf8");
    const origin = `https://localhost:${deps.wordPort}`;
    fs.writeFileSync(places.manifest, template.replaceAll("{{origin}}", origin), { mode: 0o600 });
  }

  async function install(trustCertificate: boolean): Promise<WordStatus> {
    if (!desk) throw new GatewayError("unsupported", {
      en: "The Word pane needs a Mac or Windows.",
      fr: "Le volet Word exige un Mac ou Windows.",
    });
    if (!(await desk.wordInstalled())) throw new GatewayError("not_found", {
      en: "Word not found. Install it, then try again.",
      fr: "Word introuvable. Installez-le, puis réessayez.",
    });
    const again = wasInstalled();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    await prepareCertificate(desk);
    // The page answers before Word can ask for it.
    await deps.listener.start();
    try {
      writeManifest();
      await desk.addManifest();
    } catch (error) {
      if (!again) {
        fs.rmSync(places.manifest, { force: true });
        await deps.listener.stop();
      }
      throw error;
    }
    // A « no » to the system's question is not a failure: the status says that trust is missing.
    if (trustCertificate && (await certificate(desk)) !== "trusted") await desk.trust();
    return status();
  }

  async function remove(): Promise<WordStatus> {
    if (!desk) return status();
    if (wasInstalled()) {
      await desk.removeManifest();
      fs.rmSync(places.manifest, { force: true });
    }
    await deps.listener.stop();
    if (fs.existsSync(places.ca)) {
      await desk.untrust();
      // Kept while the system still trusts it: the person said no, and can remove it later.
      if (!(await desk.isTrusted())) {
        for (const file of [places.ca, places.caDer, places.leaf]) fs.rmSync(file, { force: true });
      }
    }
    return status();
  }

  // One act at a time: two windows may ask together.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = (act: () => Promise<WordStatus>): Promise<WordStatus> => {
    const next = last.then(act, act);
    last = next.catch(() => undefined);
    return next;
  };

  return {
    status,
    install: (trustCertificate) => inTurn(() => install(trustCertificate === true)),
    remove: () => inTurn(remove),
    shouldListen: wasInstalled,
  };
}
