import path from "node:path";
import type { Citation } from "@cocoon/shared";
import type { GrantsPort } from "@cocoon/gateway";
import { isRefusal, type Office } from "./office.js";
import { fail } from "./words.js";

/** Finds words in the folders the person allowed, with the local index of the adapters. */
export async function searchFolders(grants: GrantsPort, office: Office, query: string, folders: string[]): Promise<Citation[]> {
  const words = query.trim().slice(0, 500);
  if (!words || !folders.length) return [];
  const real = folders.map((f) => grants.assert(f, "read"));
  const inside = (file: string) => real.some((f) => file === f || file.startsWith(f.endsWith(path.sep) ? f : f + path.sep));
  const unread: string[] = [];
  let shown: Citation[];
  try {
    for (const folder of real) {
      await office.run("policy_grant", { path: folder, kind: "directory", readOnly: true });
      const report = await office.run<{ unreadableFiles?: string[] }>("docs_index_folder", { folderPath: folder, lang: "eng+fra", maxOcrPages: 10, recursive: true });
      unread.push(...(report.unreadableFiles ?? []));
    }
    // The index also holds folders of earlier searches, so ask for more than what is shown.
    const { results } = await office.run<{ results: Citation[] }>("docs_search", { query: words, limit: 100 });
    const allowed = (file: string) => {
      try {
        grants.assert(file, "read");
        return true;
      } catch {
        return false;
      }
    };
    shown = results.filter((r) => inside(r.sourcePath) && allowed(r.sourcePath)).slice(0, 12);
  } catch (error) {
    throw isRefusal(error) ? error : fail.searchFailed();
  }
  // « Nothing about this » would be false: the answer may be in a file that was not read.
  if (!shown.length && unread.length) throw fail.notFoundNorRead(unread);
  return shown;
}
