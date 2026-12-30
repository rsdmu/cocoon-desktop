import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Vault } from "@cocoon/gateway";
import type { EditReceipt, ReplacedCopies } from "@cocoon/shared";

export interface FileFingerprint {
  sha256: string;
  mtimeMs: number;
  sizeBytes: number;
}

const FOLDER = "backups";
const UNFINISHED = "unfinished";
const DAY_MS = 24 * 60 * 60 * 1000;
/** The name of a revision holds its time. Earlier versions wrote the name of the file after it. */
const REVISION = /^(?:rev|restore)-(\d+)(?:-[0-9a-f]{8})?(?=-|$)/;

/**
 * Writes over a file one at a time, never over one that changed since, and keeps what stood there.
 * The backups are sealed in the vault under the name of their revision and opened only to restore.
 */
export class LocalBackupManager {
  private readonly startedAt = Date.now();
  private readonly activeLocks = new Map<string, Promise<void>>();

  constructor(
    dataDir: string,
    private readonly vault: Vault,
  ) {
    this.sealOlder(path.join(path.resolve(dataDir), FOLDER));
    this.sweepUnfinished();
  }

  /**
   * A whole copy, in clear, stands beside the file it is for until it takes its place. It goes whatever happens; the
   * place is noted first, so that one left by a power failure goes at the next start.
   */
  beside<T>(folder: string, bytes: Buffer, place: (temporary: string) => T): T {
    const id = crypto.randomUUID();
    const temporary = path.join(folder, `.${id}.cocoon.tmp`);
    this.vault.writeBytes(`${UNFINISHED}/${id}`, Buffer.from(temporary));
    try {
      fs.writeFileSync(temporary, bytes);
      return place(temporary);
    } finally {
      this.dropUnfinished(`${UNFINISHED}/${id}`, temporary);
    }
  }

  private dropUnfinished(name: string, temporary: string): void {
    try {
      fs.rmSync(temporary, { force: true });
      this.vault.remove(name);
    } catch (error) {
      console.error("[files] a half-written copy could not be deleted: it is tried again at the next start", error);
    }
  }

  private sweepUnfinished(): void {
    for (const name of this.vault.list(UNFINISHED)) {
      const temporary = this.vault.readBytes(name)?.toString("utf8") ?? "";
      if (path.basename(temporary) === `.${name.slice(UNFINISHED.length + 1)}.cocoon.tmp`) this.dropUnfinished(name, temporary);
    }
  }

  /** The first versions left the backups in clear on the disk. */
  private sealOlder(folder: string): void {
    if (!fs.existsSync(folder)) return;
    for (const file of fs.readdirSync(folder)) {
      const revisionId = REVISION.exec(file)?.[0];
      if (!revisionId) continue;
      const name = `${FOLDER}/${revisionId}`;
      if (!this.vault.readBytes(name)) this.vault.writeBytes(name, fs.readFileSync(path.join(folder, file)));
    }
    fs.rmSync(folder, { recursive: true, force: true });
  }

  /** The revisions that can still be restored. */
  kept(): Set<string> {
    return new Set(this.vault.list(FOLDER).map((name) => name.slice(FOLDER.length + 1)));
  }

  /** Deletes the backups older than `keepDays`; none with null. With 0, those of this run stay until `clear`. */
  sweep(keepDays: number | null): void {
    if (keepDays === null) return;
    const oldest = keepDays === 0 ? this.startedAt : Date.now() - keepDays * DAY_MS;
    for (const revisionId of this.kept()) {
      if (Number(REVISION.exec(revisionId)?.[1] ?? 0) < oldest) this.vault.remove(`${FOLDER}/${revisionId}`);
    }
  }

  size(): ReplacedCopies {
    const names = this.vault.list(FOLDER);
    return { files: names.length, bytes: names.reduce((sum, name) => sum + this.vault.size(name), 0) };
  }

  /** One that the disk does not let go never keeps the others. */
  clear(): ReplacedCopies {
    for (const name of this.vault.list(FOLDER)) {
      try {
        this.vault.remove(name);
      } catch (error) {
        console.error("[files] a copy of a replaced file could not be deleted", error);
      }
    }
    return this.size();
  }

  private sha256Buffer(data: Buffer): string {
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  fingerprintFile(filePath: string): FileFingerprint | null {
    if (!fs.existsSync(filePath)) {
      return null;
    }
    const stat = fs.statSync(filePath);
    const data = fs.readFileSync(filePath);
    return {
      sha256: this.sha256Buffer(data),
      mtimeMs: stat.mtimeMs,
      sizeBytes: stat.size,
    };
  }

  private async withFileLock<T>(filePath: string, work: () => Promise<T>): Promise<T> {
    const lockKey = path.resolve(filePath);
    const previous = this.activeLocks.get(lockKey) ?? Promise.resolve();

    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });

    const chain = previous.then(() => current);
    this.activeLocks.set(lockKey, chain);

    await previous;
    try {
      return await work();
    } finally {
      release();
      if (this.activeLocks.get(lockKey) === chain) {
        this.activeLocks.delete(lockKey);
      }
    }
  }

  private assertNotStale(
    targetPath: string,
    expected?: FileFingerprint | null,
  ): FileFingerprint | null {
    const current = this.fingerprintFile(targetPath);
    if (!expected) {
      return current;
    }
    if (!current) {
      throw new Error(
        `Stale edit prevented: "${path.basename(targetPath)}" was moved or removed since preview.`,
      );
    }
    if (
      current.sha256 !== expected.sha256 ||
      Math.abs(current.mtimeMs - expected.mtimeMs) > 1000
    ) {
      throw new Error(
        `Stale edit prevented: "${path.basename(targetPath)}" changed on disk after preview was generated. Re-run the preview to review the latest version.`,
      );
    }
    return current;
  }

  private createBackupIfExists(targetPath: string, revisionId: string): {
    backupPath: string | null;
    previousSha256: string | null;
  } {
    if (!fs.existsSync(targetPath)) {
      return { backupPath: null, previousSha256: null };
    }
    const bytes = fs.readFileSync(targetPath);
    const name = `${FOLDER}/${revisionId}`;
    this.vault.writeBytes(name, bytes);
    return { backupPath: name, previousSha256: this.sha256Buffer(bytes) };
  }

  async writeAtomicWithBackup(params: {
    targetPath: string;
    content: Buffer | string;
    summary: string;
    expectedFingerprint?: FileFingerprint | null;
    unsupportedWarnings?: string[];
  }): Promise<EditReceipt> {
    const targetPath = path.resolve(params.targetPath);
    return this.withFileLock(targetPath, async () => {
      this.assertNotStale(targetPath, params.expectedFingerprint);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });

      const revisionId = `rev-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const { backupPath, previousSha256 } = this.createBackupIfExists(
        targetPath,
        revisionId,
      );

      const buffer =
        typeof params.content === "string"
          ? Buffer.from(params.content, "utf-8")
          : params.content;
      this.beside(path.dirname(targetPath), buffer, (temporary) => {
        // Who may read the file does not change.
        if (fs.existsSync(targetPath)) fs.chmodSync(temporary, fs.statSync(targetPath).mode & 0o777);
        fs.renameSync(temporary, targetPath);
      });

      return {
        targetPath,
        backupPath,
        revisionId,
        previousSha256,
        newSha256: this.sha256Buffer(buffer),
        createdAt: new Date().toISOString(),
        summary: params.summary,
        unsupportedWarnings: params.unsupportedWarnings ?? [],
      };
    });
  }

  async restoreFromReceipt(receipt: EditReceipt): Promise<EditReceipt> {
    const targetPath = path.resolve(receipt.targetPath);
    return this.withFileLock(targetPath, async () => {
      const backupData = this.vault.readBytes(`${FOLDER}/${receipt.revisionId}`);
      if (!backupData) {
        throw new Error(
          `No backup snapshot exists for revision ${receipt.revisionId}. Only edits that replaced a previous file can be restored from backup.`,
        );
      }

      const restoreRevisionId = `restore-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const { backupPath: preRestoreBackup, previousSha256 } =
        this.createBackupIfExists(targetPath, restoreRevisionId);

      this.beside(path.dirname(targetPath), backupData, (temporary) => fs.renameSync(temporary, targetPath));

      return {
        targetPath,
        backupPath: preRestoreBackup,
        revisionId: restoreRevisionId,
        previousSha256,
        newSha256: this.sha256Buffer(backupData),
        createdAt: new Date().toISOString(),
        summary: `Restored "${path.basename(targetPath)}" to version prior to ${receipt.revisionId}`,
        unsupportedWarnings: [],
      };
    });
  }
}
