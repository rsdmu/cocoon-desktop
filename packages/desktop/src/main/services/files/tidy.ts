import type { Bus, SessionsPort, SettingsPort, Vault } from "@cocoon/gateway";
import type { LocalBackupManager } from "../../localBackup.js";
import { keysIn, type Stash } from "./stash.js";

interface TidyDeps {
  vault: Vault;
  bus: Bus;
  settings: SettingsPort;
  sessions: SessionsPort;
  backups: LocalBackupManager;
  forget: Stash["forget"];
}

/**
 * The copies of the person's files leave with the history. An original lives as long as a stored
 * document names it, in its present or an earlier version; a backup as long as the settings say,
 * or until the last conversation is deleted. Many deleted at once ask for one pass only.
 */
export function createTidy({ vault, bus, settings, sessions, backups, forget }: TidyDeps): { now(): void; dispose(): void } {
  let waiting: NodeJS.Timeout | null = null;
  let deleted = false;

  const now = (): void => {
    if (waiting) clearTimeout(waiting);
    waiting = null;
    try {
      if (deleted && sessions.list().length === 0) backups.clear();
      else backups.sweep(settings.get().keepHistoryDays);
      deleted = false;
      forget(new Set(vault.list("docs").flatMap((name) => keysIn(vault.readBytes(name)?.toString("utf8") ?? ""))));
    } catch (error) {
      // A document that cannot be read now may still need its original: the next pass tries again.
      console.error("[files] the private copies could not be tidied", error);
    }
  };
  const stop = bus.on((event) => {
    if (event.type !== "session_deleted" && event.type !== "doc_closed") return;
    deleted ||= event.type === "session_deleted";
    waiting ??= setTimeout(now, 50).unref();
  });

  return {
    now,
    /** The last conversations can be deleted when the app closes: one more pass, at once. */
    dispose() {
      stop();
      now();
      if (settings.get().keepHistoryDays === 0) backups.clear();
    },
  };
}
