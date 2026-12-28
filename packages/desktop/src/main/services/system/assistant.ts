import type { Bilingual, ModelReadinessStatus, ModelSetupProgressEvent } from "@cocoon/shared";
import type { AdapterBridge } from "../../adapterBridge.js";
import type { ModelLifecycleService } from "../../modelLifecycle.js";
import { GatewayError, type SystemPort } from "@cocoon/gateway";

export interface AssistantDeps {
  lifecycle: Pick<ModelLifecycleService, "getStatus" | "lookForCard" | "prepareLocalModel" | "cancelPrepare" | "rollbackLocalModel">;
  bridge: Pick<AdapterBridge, "dispose">;
}

type AssistantPort = Pick<SystemPort, "model" | "prepareModel" | "cancelModel" | "rollbackModel" | "onModel">;
type Listener = Parameters<SystemPort["onModel"]>[0];

/** Reading the computer takes a moment and its memory does not change: one reading serves for a while. */
const STATUS_LIFE_MS = 15_000;
const NOT_READY: Bilingual = {
  en: "Assistant not installed. Check your connection and free space, then try again.",
  fr: "Assistant non installé. Vérifiez votre connexion et l’espace libre, puis réessayez.",
};

/** The files of the assistant on this computer: their state, their arrival, the way back. */
export function createAssistant({ lifecycle, bridge }: AssistantDeps): AssistantPort {
  const listeners = new Set<Listener>();
  let cached: { at: number; status: ModelReadinessStatus } | null = null;
  let working = false;
  let looked = false;

  const status = (fresh = false): ModelReadinessStatus => {
    // While files arrive, progress comes ten times a second: the computer is not read again each time.
    if (!fresh && cached && (working || Date.now() - cached.at < STATUS_LIFE_MS)) return cached.status;
    cached = { at: Date.now(), status: lifecycle.getStatus() };
    return cached.status;
  };

  const tell = (progress: ModelSetupProgressEvent | null, fresh = false) => {
    // The technical reason stays out of the screens; what to do next is what helps.
    const shown =
      progress?.phase === "error" ? { ...progress, messageEn: NOT_READY.en, messageFr: NOT_READY.fr, filename: undefined } : progress;
    const now = status(fresh);
    for (const listener of listeners) listener(now, shown);
  };

  const claim = () => {
    if (working) {
      throw new GatewayError("busy", {
        en: "The assistant is already installing.",
        fr: "L’installation est déjà en cours.",
      });
    }
    working = true;
  };

  const onProgress = (progress: ModelSetupProgressEvent) => tell(progress);

  /** The new files are read at the next question: the engine that holds the old ones is let go. */
  const settle = async () => {
    working = false;
    await bridge.dispose().catch(() => undefined);
    tell(null, true);
  };

  return {
    model() {
      if (!looked) {
        looked = true;
        void lifecycle.lookForCard().then((found) => found && tell(null, true));
      }
      return status();
    },

    prepareModel(upgrade) {
      claim();
      lifecycle
        .prepareLocalModel({ upgrade, onProgress })
        .catch(() => undefined) // Already told, as an `error` progress.
        .then(settle)
        .catch(() => undefined);
    },

    cancelModel() {
      lifecycle.cancelPrepare();
      return status();
    },

    async rollbackModel() {
      if (!status(true).canRollback) throw new GatewayError("not_found", { en: "No previous version.", fr: "Aucune version précédente." });
      claim();
      try {
        await lifecycle.rollbackLocalModel(onProgress);
      } catch {
        throw new GatewayError("internal", {
          en: "Previous version not restored. The current one still works.",
          fr: "Version précédente non rétablie. La version actuelle fonctionne toujours.",
        });
      } finally {
        await settle();
      }
      return status();
    },

    onModel(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
