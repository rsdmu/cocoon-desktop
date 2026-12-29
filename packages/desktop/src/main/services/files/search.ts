import fs from "node:fs";
import path from "node:path";
import type { Citation } from "@cocoon/shared";
import type { FilesPort, GrantsPort, Vault } from "@cocoon/gateway";
import { isRefusal, type Office } from "./office.js";
import { keyFor, type Stash } from "./stash.js";
import { fail } from "./refusals.js";

interface SearchDeps {
  grants: GrantsPort;
  office: Office;
  stash: Stash;
  vault: Vault;
  dataDir: string;
}

export interface FolderSearch {
  searchFolders: FilesPort["searchFolders"];
  /** Deletes the words of every folder the person no longer allows. */
  forgetRevoked(): void;
}

const FOLDER = "search";
/** The time one search has to read what is new. A folder of some thousand files is read in several. */
const SECONDS = 60;
const INDEX = /^(.+)\.sqlite$/;

/**
 * Finds words in the folders the person allowed. Each folder has its own index, sealed in the vault:
 * it is in clear only inside the folder of one act, and leaves with the permission.
 */
export function createFolderSearch({ grants, office, stash, vault, dataDir }: SearchDeps): FolderSearch {
  // The first versions kept the words of every folder in clear, in one file.
  for (const end of ["", "-journal"]) fs.rmSync(path.join(dataDir, `search_index.sqlite3${end}`), { force: true });

  const allowed = (place: string): boolean => {
    try {
      grants.assert(place, "read");
      return true;
    } catch {
      return false;
    }
  };

  const forgetRevoked = (): void => {
    for (const name of vault.list(FOLDER)) {
      const base = INDEX.exec(name)?.[1];
      if (!base) continue;
      const owner = vault.read<{ folder: string }>(`${base}.json`);
      if (owner && allowed(owner.folder)) continue;
      vault.remove(name);
      vault.remove(`${base}.json`);
    }
  };

  // One at a time: two searches of the same folder share its index and its permission.
  let lane: Promise<unknown> = Promise.resolve();
  /** Reads what changed in one folder, then looks for the words in it. */
  const searchOne = (folder: string, query: string): Promise<{ results: Citation[]; unread: string[]; left: number }> =>
    stash.withFolder(async (work) => {
      const base = `${FOLDER}/${keyFor(Buffer.from(folder))}`;
      const indexPath = path.join(work, "index.sqlite");
      const before = vault.readBytes(`${base}.sqlite`);
      if (before) fs.writeFileSync(indexPath, before, { mode: 0o600 });
      const { id: grantId } = await office.run<{ id: string }>("policy_grant", { path: folder, kind: "directory", readOnly: true });
      let changed = true;
      try {
        const report = await office.run<{ unreadableFiles: string[]; leftFiles: string[]; changed: boolean }>("docs_index_folder", { folderPath: folder, indexPath, seconds: SECONDS });
        changed = report.changed || !before;
        const { results } = await office.run<{ results: Citation[] }>("docs_search", { query, indexPath, limit: 100 });
        return { results, unread: report.unreadableFiles, left: report.leftFiles.length };
      } finally {
        // Also after a failure: a large folder goes on from here the next time. A journal means a file half written.
        // The permission can have been removed meanwhile.
        if (changed && fs.existsSync(indexPath) && !fs.existsSync(`${indexPath}-journal`) && allowed(folder)) {
          vault.write(`${base}.json`, { folder });
          vault.writeBytes(`${base}.sqlite`, fs.readFileSync(indexPath));
        }
        await office.run("policy_revoke", { grantId }).catch(() => undefined);
      }
    });

  return {
    forgetRevoked,

    async searchFolders(query, folders, tell) {
      const words = query.trim().slice(0, 500);
      if (!words || !folders.length) return [];
      const real = [...new Set(folders.map((f) => grants.assert(f, "read")))];
      const found: Citation[] = [];
      const unread: string[] = [];
      let left = 0;
      try {
        for (const folder of real) {
          const turn = lane.then(() => searchOne(folder, words));
          lane = turn.catch(() => undefined);
          const one = await turn;
          found.push(...one.results);
          unread.push(...one.unread);
          left += one.left;
        }
      } catch (error) {
        throw isRefusal(error) ? error : fail.searchFailed(error);
      }
      const seen = new Set<string>();
      const shown = found
        .filter((r) => allowed(r.sourcePath) && !seen.has(`${r.sourcePath}\n${r.location}\n${r.excerpt}`) && seen.add(`${r.sourcePath}\n${r.location}\n${r.excerpt}`))
        .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))
        .slice(0, 12);
      // « Nothing about this » would be false: the answer may be in a file that was not read.
      const nothing = !shown.length && (unread.length > 0 || left > 0);
      if (left || (unread.length && !nothing)) tell?.(left, nothing ? [] : unread);
      if (nothing) throw fail.notFoundNorRead(unread, left > 0);
      return shown;
    },
  };
}
