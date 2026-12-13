import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { EditReceipt } from "@cocoon/shared";

export interface FileFingerprint {
  sha256: string;
  mtimeMs: number;
  sizeBytes: number;
}

/**
 * Single-writer file lock registry + SHA-256 stale-edit detection + recoverable backups.
 * Enforces Cocoon's core file safety invariants in the desktop main process.
 */
export class LocalBackupManager {
  private readonly backupDir: string;
  private readonly activeLocks = new Map<string, Promise<void>>();

  constructor(dataDir: string) {
    this.backupDir = path.join(path.resolve(dataDir), "backups");
    fs.mkdirSync(this.backupDir, { recursive: true });
  }

  sha256Buffer(data: Buffer): string {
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

  async withFileLock<T>(filePath: string, work: () => Promise<T>): Promise<T> {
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

  assertNotStale(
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

  createBackupIfExists(targetPath: string, revisionId: string): {
    backupPath: string | null;
    previousSha256: string | null;
  } {
    const fp = this.fingerprintFile(targetPath);
    if (!fp) {
      return { backupPath: null, previousSha256: null };
    }
    const safeName = path.basename(targetPath).replace(/[^a-zA-Z0-9._-]/g, "_");
    const backupPath = path.join(this.backupDir, `${revisionId}-${safeName}`);
    fs.copyFileSync(targetPath, backupPath);
    return { backupPath, previousSha256: fp.sha256 };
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
      const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.cocoon.tmp`;
      fs.writeFileSync(tmpPath, buffer);
      fs.renameSync(tmpPath, targetPath);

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
      if (!receipt.backupPath || !fs.existsSync(receipt.backupPath)) {
        throw new Error(
          `No backup snapshot exists for revision ${receipt.revisionId}. Only edits that replaced a previous file can be restored from backup.`,
        );
      }

      const restoreRevisionId = `restore-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
      const { backupPath: preRestoreBackup, previousSha256 } =
        this.createBackupIfExists(targetPath, restoreRevisionId);

      const backupData = fs.readFileSync(receipt.backupPath);
      const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.restore.tmp`;
      fs.writeFileSync(tmpPath, backupData);
      fs.renameSync(tmpPath, targetPath);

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
