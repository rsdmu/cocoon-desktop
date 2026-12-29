import fs from "node:fs";
import path from "node:path";
import { bytesKept, downloadVariant, failureOf, ModelDownloadError, type ModelVariantSpec } from "@cocoon/model-manager";
import type { ModelSetupProgressEvent, VoiceStatus } from "@cocoon/shared";
import { GatewayError, type Bus, type SessionsPort, type Vault, type VoicePort } from "@cocoon/gateway";
import { createDictations } from "./dictation.js";
import { createHearing } from "./hearing.js";
import { createRecordings } from "./recordings.js";
import { whoSpeaks } from "./speakers/index.js";

/** What turns sound into words: a program that Cocoon ships, and the files it reads, which come after a yes. `{model}` in `args` is the file of that role. */
interface VoiceManifest extends Pick<ModelVariantSpec, "id" | "repo" | "revision" | "quantization" | "files"> {
  program: string;
  args: string[];
  keyName: string;
  /** Meetings are offered. Not before a real one of an hour was tried, with a real microphone. */
  meetings?: boolean;
  /** What tells the voices of a meeting apart. It comes with the others, and only where meetings are offered. */
  speakers?: Pick<ModelVariantSpec, "files">;
}

interface VoiceDeps {
  bus: Bus;
  vault: Vault;
  sessions: Pick<SessionsPort, "get" | "used">;
  /** A meeting begins: what else holds memory can give it back. */
  onMeeting(): void;
  /** The files stand in it, and nothing else: it is deleted with them. */
  dir: string;
  binDir: string;
  manifestPath: string;
}

const PROGRESS_MS = 100;
/** What stays free on the disk once the files are there, and while a meeting is recorded: one of four hours takes nearly all of it. */
const ROOM_BYTES = 0.5 * 1024 ** 3;

const freeAt = (folder: string): number => {
  const { bavail, bsize } = fs.statfsSync(folder);
  return bavail * bsize;
};
const sizeAt = (file: string): number => fs.statSync(file, { throwIfNoEntry: false })?.size ?? -1;

const notHere = (): GatewayError =>
  new GatewayError("unsupported", { en: "Cocoon cannot turn speech into words on this computer.", fr: "Cocoon ne peut pas écrire ce qu’on dit sur cet ordinateur." });
const missing = (): GatewayError =>
  new GatewayError("model_missing", { en: "Download the voice files first.", fr: "Téléchargez d’abord les fichiers de la voix." });
const inUse = (): GatewayError =>
  new GatewayError("busy", { en: "The microphone is in use in another window.", fr: "Le micro sert dans une autre fenêtre." });
const atWork = (): GatewayError =>
  new GatewayError("busy", { en: "The voice files are already on their way.", fr: "Les fichiers de la voix arrivent déjà." });

/** Null when this Cocoon ships no program for the voice: then nothing of it shows. */
function readManifest({ manifestPath, binDir }: VoiceDeps): { voice: VoiceManifest; variant: ModelVariantSpec; file: string } | null {
  let voice: VoiceManifest;
  try {
    const { speakers, ...rest } = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as VoiceManifest;
    voice = { ...rest, files: [...rest.files, ...((rest.meetings && speakers?.files) || [])] };
  } catch {
    return null;
  }
  const file = [voice.program, `${voice.program}.exe`].map((name) => path.resolve(binDir, name)).find((one) => sizeAt(one) > 0);
  return file ? { voice, file, variant: { ...voice, precisionRank: 1, minSystemRamGb: 0, estimatedRuntimeRamGb: 0 } } : null;
}

export function createVoice(deps: VoiceDeps): VoicePort {
  const { bus, dir } = deps;
  const known = readManifest(deps);
  const total = known?.voice.files.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0) ?? 0;
  let coming: { stop: AbortController; done: Promise<void> } | null = null;

  const need = () => {
    if (!known) throw notHere();
    return known;
  };
  const status = (): VoiceStatus => {
    const { variant, voice } = need();
    const here = variant.files.every(({ filename, sizeBytes }) => sizeAt(path.join(dir, filename)) === sizeBytes);
    return { state: coming ? "downloading" : here ? "ready" : "missing", bytes: total, keptBytes: here ? total : bytesKept(variant, dir), ...(voice.meetings ? { meetings: true } : {}) };
  };
  const tell = (phase: ModelSetupProgressEvent["phase"] | null, bytesDownloaded = 0, why?: ModelSetupProgressEvent["why"]) => {
    const progress: ModelSetupProgressEvent | null = phase && {
      operation: "install", phase, bytesDownloaded, totalBytes: total, percent: Math.floor((bytesDownloaded / total) * 100), messageEn: "", messageFr: "", ...(why ? { why } : {}),
    };
    bus.emit({ type: "voice", status: status(), progress });
  };

  const at = (role: string): string => path.join(dir, need().voice.files.find((one) => one.role === role)?.filename ?? "");
  const hearing = createHearing(() => {
    const { voice, file } = need();
    return { file, args: voice.args.map((arg) => arg.replace(/^\{(\w+)\}$/, (_all, role: string) => at(role))), keyName: voice.keyName, stateDir: dir, model: at("model") };
  });
  const dictations = createDictations(hearing.read);
  const assertReady = (): void => {
    if (status().state !== "ready") throw missing();
  };
  const recordings = createRecordings({
    vault: deps.vault, bus, sessions: deps.sessions, read: hearing.read,
    tellApart: (total, sound, signal) =>
      whoSpeaks({ segmentation: at("segmentation"), embedding: at("embedding"), plda: at("plda"), transform: at("transform") }, total, sound, signal),
    assertFree() {
      assertReady();
      if (dictations.isOpen()) throw inUse();
    },
    onOpen() {
      deps.onMeeting();
      hearing.warm();
    },
    hasRoom: () => freeAt(path.dirname(dir)) > ROOM_BYTES,
  });

  const download = async (variant: ModelVariantSpec, signal: AbortSignal): Promise<void> => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (freeAt(dir) < total - bytesKept(variant, dir) + ROOM_BYTES) throw new ModelDownloadError("Not enough free space on the disk.", undefined, "space");
    const came = new Map<string, number>();
    let last = 0;
    await downloadVariant(variant, dir, {
      signal,
      onProgress({ filename, bytesDownloaded, phase }) {
        came.set(filename, bytesDownloaded);
        if (phase === "complete" || (phase === "downloading" && Date.now() - last < PROGRESS_MS)) return;
        last = Date.now();
        tell(phase, [...came.values()].reduce((sum, one) => sum + one, 0));
      },
    });
  };

  const cancel = async (): Promise<void> => {
    coming?.stop.abort();
    await coming?.done;
  };

  return {
    status: () => known && status(),

    prepare() {
      const { variant } = need();
      if (coming) throw atWork();
      const stop = new AbortController();
      const done = download(variant, stop.signal).then(
        () => ({ phase: "done" as const, why: undefined }),
        (error: unknown) => (stop.signal.aborted ? { phase: "cancelled" as const, why: undefined } : { phase: "error" as const, why: failureOf(error) }),
      ).then(({ phase, why }) => {
        coming = null;
        tell(phase, phase === "done" ? total : 0, why);
        // Nothing is on its way any more: a screen that opens now has nothing to show.
        if (phase !== "error") tell(null);
      });
      coming = { stop, done };
      tell("checking");
    },

    async cancel() {
      await cancel();
      return status();
    },

    async remove() {
      need();
      await cancel();
      dictations.dropAll();
      await hearing.stop();
      fs.rmSync(dir, { recursive: true, force: true });
      tell(null);
      return status();
    },

    async dictate(id, part, last, wav) {
      assertReady();
      if (part === 0) {
        recordings.assertNone();
        hearing.warm();
      }
      return dictations.add(id, part, last, wav);
    },
    drop: dictations.drop,
    recordings: recordings.port,

    async dispose() {
      coming?.stop.abort();
      dictations.dropAll();
      recordings.dispose();
      await hearing.stop();
    },
  };
}
