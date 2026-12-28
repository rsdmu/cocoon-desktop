import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { CanvasDoc, EditReceipt, SaveInput } from "@cocoon/shared";
import type { LocalBackupManager } from "../../localBackup.js";
import type { PermissionStore } from "../../permissions.js";
import type { FilesPort, GrantsPort, Images, SettingsPort } from "@cocoon/gateway";
import { safeName, type Make } from "./make.js";
import { isRefusal } from "./office.js";
import { sha256 } from "./stash.js";
import { fail } from "./refusals.js";

/** Writes to the person's folders: a copy never replaces, a replacement always keeps a backup. */
export interface SaverDeps {
  grants: GrantsPort;
  permissions: PermissionStore;
  backups: LocalBackupManager;
  settings: SettingsPort;
  make: Make;
}

export function createSaver({ grants, permissions, backups, settings, make }: SaverDeps): Pick<FilesPort, "save" | "restore"> {
  /** Where a copy goes: a folder, a full path, or the save folder. */
  function copyTarget(input: SaveInput, fileName: string): { folder: string; name: string } {
    const asked = input.path?.trim() ? path.resolve(input.path) : grants.saveFolder();
    const isFolder = !input.path?.trim() || (fs.statSync(asked, { throwIfNoEntry: false })?.isDirectory() ?? !path.extname(asked));
    if (!isFolder && path.extname(asked).toLowerCase() !== `.${input.format}`) throw fail.wrongEnding(input.format);
    return isFolder ? { folder: asked, name: fileName } : { folder: path.dirname(asked), name: path.basename(asked) };
  }

  /** Takes the first free name in one act, so that two saves at once never write over each other. */
  function writeCopy(folder: string, name: string, bytes: Buffer): string {
    grants.assert(path.join(folder, name), "write");
    fs.mkdirSync(folder, { recursive: true });
    const ext = path.extname(name);
    const base = path.basename(name, ext);
    const temporary = path.join(folder, `.${crypto.randomUUID()}.cocoon.tmp`);
    fs.writeFileSync(temporary, bytes);
    try {
      for (let n = 1; n < 1000; n += 1) {
        const target = grants.assert(path.join(folder, n === 1 ? name : `${base} (${n})${ext}`), "write");
        try {
          try {
            fs.linkSync(temporary, target);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "EEXIST") throw error;
            // Some drives (USB keys, network) have no links.
            fs.copyFileSync(temporary, target, fs.constants.COPYFILE_EXCL);
          }
          return target;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
      }
      throw fail.notWritten();
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }

  async function overwrite(doc: CanvasDoc, input: SaveInput, expected: string | null, summary: string, images: Images, original?: () => Buffer | null): Promise<EditReceipt> {
    const asked = input.path?.trim() || doc.savedPath || doc.sourcePath;
    if (!asked) throw fail.nothingToReplace();
    const target = grants.assert(asked, "write");
    const name = path.basename(target);
    if (path.extname(target).toLowerCase() !== `.${input.format}`) throw fail.wrongEnding(input.format);
    const check = () => {
      const now = backups.fingerprintFile(target);
      if (!now) throw fail.missing(name);
      // Without a known fingerprint, only a file that Cocoon itself wrote last may be replaced.
      if (now.sha256 !== (expected ?? permissions.listRevisions(target)[0]?.newSha256)) throw fail.changed(name);
      return now;
    };
    check();
    const made = await make(doc, input.format, input.marked ?? false, settings.get().locale, images, original);
    const fingerprint = check();
    return backups
      .writeAtomicWithBackup({ targetPath: target, content: made.bytes, summary, expectedFingerprint: fingerprint, unsupportedWarnings: made.warnings.map((w) => w[settings.get().locale]) })
      .catch((error: unknown) => {
        throw error instanceof Error && error.message.startsWith("Stale edit") ? fail.changed(name) : fail.notWritten(error);
      });
  }

  return {
    async save(doc, input, expectedSha256, images, original) {
      const { locale } = settings.get();
      const summary = locale === "fr" ? `« ${doc.title} » enregistré` : `Saved “${doc.title}”`;
      let receipt: EditReceipt;
      if (input.mode === "overwrite") receipt = await overwrite(doc, input, expectedSha256, summary, images, original);
      else {
        const { folder, name } = copyTarget(input, `${safeName(doc.title)}.${input.format}`);
        grants.assert(path.join(folder, name), "write");
        const made = await make(doc, input.format, input.marked ?? false, locale, images, original);
        let targetPath: string;
        try {
          targetPath = writeCopy(folder, name, made.bytes);
        } catch (error) {
          throw isRefusal(error) ? error : fail.notWritten(error);
        }
        receipt = {
          targetPath,
          backupPath: null,
          revisionId: `rev-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`,
          previousSha256: null,
          newSha256: sha256(made.bytes),
          createdAt: new Date().toISOString(),
          summary,
          unsupportedWarnings: made.warnings.map((w) => w[locale]),
        };
      }
      permissions.recordReceipt(receipt);
      return receipt;
    },

    async restore(receipt) {
      // Only the receipt kept here is believed: the one in a request could name any two files.
      const known = permissions.getRevision(receipt.revisionId);
      if (!known || !backups.kept().has(known.revisionId)) throw fail.noBackup();
      grants.assert(known.targetPath, "write");
      const restored = await backups.restoreFromReceipt(known).catch((error: unknown) => {
        throw fail.notWritten(error);
      });
      permissions.recordReceipt(restored);
      return restored;
    },
  };
}
