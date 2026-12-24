import fs from "node:fs";
import type { AdapterBridge } from "../adapterBridge.js";
import { loadBundledExamples } from "../examplesLoader.js";
import type { PermissionStore } from "../permissions.js";
import { GatewayError, type SystemPort } from "@cocoon/gateway";
import { createAssistant, type AssistantDeps } from "./system/assistant.js";
import { createUpdates, type UpdatesDeps } from "./system/updates.js";

export interface SystemDeps extends AssistantDeps, UpdatesDeps {
  bridge: Pick<AdapterBridge, "dispose" | "getDiagnostics" | "readLicenseNotices">;
  permissions: Pick<PermissionStore, "listGrants">;
  examplesDir: string;
  /** True when a connection may reach the network. */
  online: () => boolean;
}

/** This computer and this copy of Cocoon: the assistant's files, updates, facts for « About », examples. */
export function createSystem(deps: SystemDeps): SystemPort {
  const { bridge, settings } = deps;
  const updates = createUpdates(deps);
  const examples = () => loadBundledExamples(deps.examplesDir, settings.get().locale).filter((example) => fs.existsSync(example.filePath));

  return {
    ...createAssistant(deps),
    ...updates,

    diagnostics() {
      const folders = deps.permissions.listGrants().filter((grant) => grant.kind === "directory").length;
      return bridge.getDiagnostics(updates.updates().currentVersion, folders, !deps.online() && !settings.get().updatesOptIn);
    },

    licences: () => bridge.readLicenseNotices(),

    examples: () =>
      examples().map((example) => ({
        id: example.id,
        title: { en: example.titleEn, fr: example.titleFr },
        prompt: { en: example.suggestedPromptEn, fr: example.suggestedPromptFr },
        shortcut: example.shortcut,
      })),

    examplePath(id) {
      const found = examples().find((example) => example.id === id);
      if (!found) {
        throw new GatewayError("not_found", { en: "This example is not available.", fr: "Cet exemple n’est pas disponible." });
      }
      return found.filePath;
    },
  };
}
