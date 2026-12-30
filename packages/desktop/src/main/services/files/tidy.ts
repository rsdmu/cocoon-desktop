import type { Bus, SettingsPort, Vault } from "@cocoon/gateway";
import type { LocalBackupManager } from "../../localBackup.js";
import { keysIn } from "./stash.js";

interface TidyDeps {
  vault: Vault;
  bus: Bus;
  settings: SettingsPort;
  backups: LocalBackupManager;
  forget(keysStillUsed: Set<string>, filesNamed: Set<string>): void;
}

/** The files that a stored document was opened from, or saved to. */
const filesIn = (text: string): string[] => [...text.matchAll(/"(?:sourcePath|savedPath)":("(?:[^"\\]|\\.)*")/g)].map(([, name]) => JSON.parse(name!) as string);

/**
 * The copies of the person's files leave with the history. An original lives as long as a stored
 * document names it, in its present or an earlier version; a backup as long as the settings say:
 * « Delete all » promises that it stays. What was saved, and where, is known as long as one of the two needs it. Many deleted at once ask for one pass only.
 */
export function createTidy({ vault, bus, settings, backups, forget }: TidyDeps): { now(): void; dispose(): void } {
  let waiting: NodeJS.Timeout | null = null;

  const now = (): void => {
    if (waiting) clearTimeout(waiting);
    waiting = null;
    try {
      backups.sweep(settings.get().keepHistoryDays);
      const texts = vault.list("docs").map((name) => vault.readBytes(name)?.toString("utf8") ?? "");
      forget(new Set(texts.flatMap(keysIn)), new Set(texts.flatMap(filesIn)));
    } catch (error) {
      // A document that cannot be read now may still need its original: the next pass tries again.
      console.error("[files] the private copies could not be tidied", error);
    }
  };
  const stop = bus.on((event) => {
    if (event.type !== "session_deleted" && event.type !== "doc_closed") return;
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
