import path from "node:path";
import type { AdapterBridge } from "../../adapterBridge.js";
import type { LocalBackupManager } from "../../localBackup.js";
import type { PermissionStore } from "../../permissions.js";
import { Receipts } from "../../receipts.js";
import type { FilesPort, GrantsPort, HostPort, SettingsPort, Vault } from "@cocoon/gateway";
import { citationsOf, wordsOf } from "./extract.js";
import { createMaker } from "./make.js";
import { createOffice } from "./office.js";
import { createOpener } from "./open.js";
import { createSaver } from "./save.js";
import { createFolderSearch, type FolderSearch } from "./search.js";
import { createStash, sha256, type Stash } from "./stash.js";

interface FilesDeps {
  bridge: AdapterBridge;
  grants: GrantsPort;
  permissions: PermissionStore;
  backups: LocalBackupManager;
  settings: SettingsPort;
  host: HostPort;
  vault: Vault;
  dataDir: string;
}

/** What the composition also needs: originals leave with the last document that names them, an index with its folder. */
interface Files extends FilesPort {
  forget(keysStillUsed: Set<string>, filesNamed: Set<string>): void;
  forgetRevoked: FolderSearch["forgetRevoked"];
}

/** Real files, both ways: `open.ts` reads them, `make.ts` makes their bytes, `save.ts` writes them. */
export function createFiles({ bridge, grants, permissions, backups, settings, host, vault, dataDir }: FilesDeps): Files {
  const stash = createStash(dataDir, vault);
  const office = createOffice(bridge, stash);
  const { open, parse, readGranted } = createOpener({ grants, stash, office });
  const receipts = permissions.handOver((older) => new Receipts(vault, older));
  const make = createMaker({ stash, office, host, settings, readGranted });

  return {
    ...createSaver({ grants, receipts, backups, settings, make }),
    forget(keysStillUsed, filesNamed) {
      stash.forget(keysStillUsed);
      receipts.tidy(backups.kept(), filesNamed);
    },
    open: (file) => open(file, true),
    receipts(file) {
      const kept = backups.kept();
      return receipts.of(file).map((r) => (kept.has(r.revisionId) ? r : { ...r, backupPath: null }));
    },
    copies: () => backups.size(),
    deleteCopies: () => backups.clear(),
    ...createFolderSearch({ grants, office, stash, vault, dataDir }),

    async openUpload(name, bytes) {
      const clean = path.basename(name.replace(/\\/g, "/"));
      return { title: path.basename(clean, path.extname(clean)), ...(await parse(clean, bytes, true)), sourcePath: null, sourceSha256: sha256(bytes) };
    },

    blanks: async (from) => office.readBlanks(typeof from === "string" ? (await readGranted(from)).bytes : from),

    async extract(file) {
      const opened = await open(file, false);
      const places = wordsOf(opened.content);
      const text = places.map((p) => (opened.content.kind === "text" ? p.text : `[${p.location}]\n${p.text}`)).join("\n\n");
      return { text, citations: citationsOf(places, opened.sourcePath!, path.basename(opened.sourcePath!)) };
    },

    render: (doc, format, options) => make(doc, format, options.marked ?? false, options.locale, options.images, options.original),
  };
}
