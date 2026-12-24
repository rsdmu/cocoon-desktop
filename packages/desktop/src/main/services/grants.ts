import fs from "node:fs";
import path from "node:path";
import type { FileGrant } from "@cocoon/shared";
import type { PermissionStore } from "../permissions.js";
import { GatewayError, type Bus, type GrantsPort, type SettingsPort } from "@cocoon/gateway";

const badPath = (): GatewayError =>
  new GatewayError("bad_request", {
    en: "Write the full path.",
    fr: "Écrivez le chemin complet.",
  });

const notAllowed = (mode: "read" | "write"): GatewayError =>
  new GatewayError(
    "not_allowed",
    mode === "read"
      ? {
          en: "Cocoon has no access to this file. Allow it, then try again.",
          fr: "Cocoon n’a pas accès à ce fichier. Autorisez-le, puis réessayez.",
        }
      : {
          en: "Cocoon has no access to this folder. Allow it, or choose another.",
          fr: "Cocoon n’a pas accès à ce dossier. Autorisez-le ou choisissez-en un autre.",
        },
  );

/**
 * The real place of a path, even when its last folders do not exist yet. The store resolves only
 * the direct parent; a link higher up could otherwise lead out of a granted folder.
 */
function realPlace(target: string, hops = 0): string {
  if (hops > 40) throw badPath();
  try {
    return fs.realpathSync.native(target);
  } catch {
    const parent = path.dirname(target);
    if (parent === target) return target;
    let link: string | null = null;
    try {
      link = fs.readlinkSync(target);
    } catch {
      // Not a link: it does not exist yet, or cannot be read.
    }
    if (link !== null) return realPlace(path.resolve(realPlace(parent, hops + 1), link), hops + 1);
    return path.join(realPlace(parent, hops + 1), path.basename(target));
  }
}

function whole(input: string): string {
  if (typeof input !== "string" || !input || input.length > 4096 || input.includes("\0") || !path.isAbsolute(input)) {
    throw badPath();
  }
  return path.resolve(input);
}

export function createGrants({
  store,
  bus,
  settings,
  defaultSaveFolder,
}: {
  store: PermissionStore;
  bus: Bus;
  settings: SettingsPort;
  /** Cocoon's own folder, that the person never had to allow. */
  defaultSaveFolder?: string;
}): GrantsPort {
  const list = (): FileGrant[] => store.listGrants();
  const tell = (): void => bus.emit({ type: "grants", grants: list() });

  const assert = (target: string, mode: "read" | "write"): string => {
    const real = realPlace(whole(target));
    try {
      return store.assertPathAllowed(real, mode);
    } catch {
      throw notAllowed(mode);
    }
  };

  return {
    list,
    assert,
    grant(target, kind) {
      const full = whole(target);
      if (kind !== "file" && kind !== "directory") throw badPath();
      let stat: fs.Stats;
      try {
        stat = fs.statSync(full);
      } catch {
        throw new GatewayError("not_found", {
          en: "Nothing at this path. Check it.",
          fr: "Rien à cet endroit. Vérifiez le chemin.",
        });
      }
      if (kind === "file" ? !stat.isFile() : !stat.isDirectory()) {
        throw new GatewayError(
          "bad_request",
          kind === "file"
            ? { en: "This path is not a file.", fr: "Ce chemin ne mène pas à un fichier." }
            : { en: "This path is not a folder.", fr: "Ce chemin ne mène pas à un dossier." },
        );
      }
      const grant = store.grantPath(full, kind);
      tell();
      return grant;
    },
    revoke(id) {
      if (!list().some((grant) => grant.id === id)) return;
      store.revokeGrant(id);
      tell();
    },
    /**
     * Called when something is saved. The folder of the settings when Cocoon may write there; else
     * Cocoon's own, made and allowed now, at the first save; else the store's choice.
     */
    saveFolder() {
      for (const folder of [settings.get().saveFolder, defaultSaveFolder]) {
        if (!folder) continue;
        try {
          if (folder === defaultSaveFolder && !store.isPathAllowed(folder, "write")) {
            fs.mkdirSync(folder, { recursive: true });
            store.grantPath(folder, "directory", false);
            tell();
          }
          const place = assert(folder, "write");
          fs.mkdirSync(place, { recursive: true });
          return place;
        } catch {
          // Not allowed, or on a disk that is gone: the next one.
        }
      }
      return store.getDefaultOutputDirectory();
    },
  };
}
