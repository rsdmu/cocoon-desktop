import { createHash, randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { EditReceipt } from "@cocoon/shared";

export class PathPolicyError extends Error {
  readonly code = "PATH_POLICY_DENIED" as const;
  constructor(message: string) {
    super(message);
    this.name = "PathPolicyError";
  }
}

export class StaleEditError extends Error {
  readonly code = "STALE_EDIT_DETECTED" as const;
  readonly expectedSha256: string | null;
  readonly actualSha256: string | null;
  constructor(message: string, expectedSha256: string | null, actualSha256: string | null) {
    super(message);
    this.name = "StaleEditError";
    this.expectedSha256 = expectedSha256;
    this.actualSha256 = actualSha256;
  }
}

export class FileLockContentionError extends Error {
  readonly code = "FILE_LOCK_CONTENTION" as const;
  readonly lockPath: string;
  constructor(message: string, lockPath: string) {
    super(message);
    this.name = "FileLockContentionError";
    this.lockPath = lockPath;
  }
}

export class RevisionNotFoundError extends Error {
  readonly code = "REVISION_NOT_FOUND" as const;
  readonly revisionId: string;
  constructor(revisionId: string, message?: string) {
    super(message ?? `Revision '${revisionId}' was not found in approved folders.`);
    this.name = "RevisionNotFoundError";
    this.revisionId = revisionId;
  }
}

export interface FileSnapshot {
  sha256: string;
  mtimeMs: number;
  sizeBytes: number;
}

export interface FileLockOptions {
  waitTimeoutMs?: number;
  pollIntervalMs?: number;
  staleLockMs?: number;
}

export interface FileLockHandle {
  readonly lockPath: string;
  readonly token: string;
  release(): Promise<void>;
}

export interface SafeWriteOptions {
  targetPath: string;
  content: Buffer | Uint8Array;
  expectedSha256?: string | null;
  expectedMtimeMs?: number;
  summary: string;
  unsupportedWarnings?: string[];
  lockOptions?: FileLockOptions;
}

interface LockMetadata {
  pid: number;
  hostname: string;
  token: string;
  targetPath: string;
  acquiredAtMs: number;
  createdAt: string;
}

interface RevisionRecord extends EditReceipt {
  previousMtimeMs: number | null;
}

const REVISIONS_DIR_NAME = ".cocoon-revisions";
const DEFAULT_STALE_LOCK_MS = 5 * 60 * 1000;
const MAX_SYMLINK_HOPS = 40;

export function computeSha256(data: Buffer | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

export async function statFileSnapshot(filePath: string): Promise<FileSnapshot | null> {
  try {
    const [stats, bytes] = await Promise.all([fsp.stat(filePath), fsp.readFile(filePath)]);
    return {
      sha256: computeSha256(bytes),
      mtimeMs: stats.mtimeMs,
      sizeBytes: stats.size,
    };
  } catch (err: unknown) {
    if (isErrno(err, "ENOENT")) return null;
    throw err;
  }
}

function isErrno(err: unknown, code: string): boolean {
  return typeof err === "object" && err !== null && (err as NodeJS.ErrnoException).code === code;
}

/**
 * Resolves a filesystem path to its canonical real path, resolving symlinks
 * even when the leaf (or dangling symlink target) does not yet exist on disk.
 */
function resolveCanonicalPath(rawPath: string, depth = 0): string {
  if (depth > MAX_SYMLINK_HOPS) {
    throw new PathPolicyError(`Too many symbolic link hops while resolving '${rawPath}'.`);
  }
  if (!rawPath || rawPath.includes("\0")) {
    throw new PathPolicyError("Invalid or empty filesystem path.");
  }
  const absPath = path.resolve(rawPath);

  try {
    return fs.realpathSync.native(absPath);
  } catch (err: unknown) {
    if (!isErrno(err, "ENOENT") && !isErrno(err, "ENOTDIR")) {
      throw new PathPolicyError(`Cannot resolve path '${rawPath}': ${(err as Error).message}`);
    }
  }

  // Handle a dangling symlink directly at absPath before walking upward.
  try {
    const lstat = fs.lstatSync(absPath);
    if (lstat.isSymbolicLink()) {
      const linkTarget = fs.readlinkSync(absPath);
      const nextPath = path.resolve(path.dirname(absPath), linkTarget);
      return resolveCanonicalPath(nextPath, depth + 1);
    }
  } catch {
    // absPath itself does not exist; walk ancestors below.
  }

  const parent = path.dirname(absPath);
  if (parent === absPath) {
    return absPath;
  }
  const canonicalParent = resolveCanonicalPath(parent, depth);
  const candidate = path.join(canonicalParent, path.basename(absPath));

  // If canonicalParent differs (e.g. ancestor symlink), re-check leaf for symlink.
  try {
    const lstat = fs.lstatSync(candidate);
    if (lstat.isSymbolicLink()) {
      const linkTarget = fs.readlinkSync(candidate);
      return resolveCanonicalPath(path.resolve(canonicalParent, linkTarget), depth + 1);
    }
  } catch {
    // Leaf does not exist yet; canonicalParent + basename is canonical.
  }
  return candidate;
}

function isPathWithinRoot(canonicalTarget: string, canonicalRoot: string): boolean {
  const rel = path.relative(canonicalRoot, canonicalTarget);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export class PathGuard {
  private readonly writableRoots: string[];
  private readonly readOnlyRoots: string[];

  constructor(approvedRoots: string[], options?: { readOnlyRoots?: string[] }) {
    this.writableRoots = approvedRoots.map((root) => resolveCanonicalPath(root));
    this.readOnlyRoots = (options?.readOnlyRoots ?? []).map((root) => resolveCanonicalPath(root));
  }

  getApprovedRoots(): string[] {
    return [...new Set([...this.writableRoots, ...this.readOnlyRoots])];
  }

  assertAllowed(targetPath: string, mode: "read" | "write" = "read"): string {
    const canonical = resolveCanonicalPath(targetPath);
    const allowedWritable = this.writableRoots.some((root) => isPathWithinRoot(canonical, root));
    if (allowedWritable) {
      return canonical;
    }
    if (mode === "read") {
      const allowedReadOnly = this.readOnlyRoots.some((root) => isPathWithinRoot(canonical, root));
      if (allowedReadOnly) {
        return canonical;
      }
    }
    throw new PathPolicyError(
      `Access denied (${mode}): '${targetPath}' resolves outside Cocoon's approved directories.`,
    );
  }

  assertReadable(targetPath: string): string {
    return this.assertAllowed(targetPath, "read");
  }

  assertWritable(targetPath: string): string {
    return this.assertAllowed(targetPath, "write");
  }
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: unknown) {
    return !isErrno(err, "ESRCH");
  }
}

async function tryBreakStaleLock(lockPath: string, staleLockMs: number): Promise<boolean> {
  try {
    const raw = await fsp.readFile(lockPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<LockMetadata>;
    const ageMs = typeof parsed.acquiredAtMs === "number" ? Date.now() - parsed.acquiredAtMs : 0;
    const sameHost = parsed.hostname === os.hostname();
    const deadOwner = sameHost && typeof parsed.pid === "number" && !isProcessAlive(parsed.pid);
    if (ageMs > staleLockMs || deadOwner) {
      await fsp.unlink(lockPath).catch(() => undefined);
      return true;
    }
    return false;
  } catch (err: unknown) {
    if (isErrno(err, "ENOENT")) return true;
    // Check lock file mtime if JSON is unreadable/truncated.
    try {
      const stat = await fsp.stat(lockPath);
      if (Date.now() - stat.mtimeMs > staleLockMs) {
        await fsp.unlink(lockPath).catch(() => undefined);
        return true;
      }
    } catch {
      return true;
    }
    return false;
  }
}

export async function acquireFileLock(
  targetPath: string,
  options?: FileLockOptions,
): Promise<FileLockHandle> {
  const canonicalTarget = resolveCanonicalPath(targetPath);
  const lockPath = path.join(
    path.dirname(canonicalTarget),
    `.${path.basename(canonicalTarget)}.cocoon-lock`,
  );
  const waitTimeoutMs = Math.max(0, options?.waitTimeoutMs ?? 0);
  const pollIntervalMs = Math.max(10, options?.pollIntervalMs ?? 25);
  const staleLockMs = Math.max(1000, options?.staleLockMs ?? DEFAULT_STALE_LOCK_MS);
  const token = randomBytes(12).toString("hex");
  const deadline = Date.now() + waitTimeoutMs;

  await fsp.mkdir(path.dirname(lockPath), { recursive: true });

  while (true) {
    try {
      const fh = await fsp.open(lockPath, "wx", 0o600);
      try {
        const meta: LockMetadata = {
          pid: process.pid,
          hostname: os.hostname(),
          token,
          targetPath: canonicalTarget,
          acquiredAtMs: Date.now(),
          createdAt: new Date().toISOString(),
        };
        await fh.writeFile(JSON.stringify(meta, null, 2), "utf8");
        await fh.sync();
      } finally {
        await fh.close();
      }

      let released = false;
      return {
        lockPath,
        token,
        async release(): Promise<void> {
          if (released) return;
          released = true;
          try {
            const raw = await fsp.readFile(lockPath, "utf8");
            const meta = JSON.parse(raw) as Partial<LockMetadata>;
            if (meta.token === token) {
              await fsp.unlink(lockPath);
            }
          } catch (err: unknown) {
            if (!isErrno(err, "ENOENT")) {
              throw err;
            }
          }
        },
      };
    } catch (err: unknown) {
      if (!isErrno(err, "EEXIST")) {
        throw err;
      }
      const cleared = await tryBreakStaleLock(lockPath, staleLockMs);
      if (cleared) continue;

      if (Date.now() >= deadline) {
        throw new FileLockContentionError(
          `File '${canonicalTarget}' is currently locked by another active writer.`,
          lockPath,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }
}

function makeRevisionId(): string {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "");
  return `rev_${stamp}_${randomBytes(4).toString("hex")}`;
}

async function writeFileAtomically(filePath: string, data: Buffer | Uint8Array): Promise<void> {
  const dir = path.dirname(filePath);
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.cocoon-tmp-${randomBytes(6).toString("hex")}`);
  const fh = await fsp.open(tmpPath, "wx", 0o600);
  try {
    await fh.writeFile(data);
    await fh.sync();
  } catch (err) {
    await fh.close().catch(() => undefined);
    await fsp.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
  await fh.close();
  try {
    await fsp.rename(tmpPath, filePath);
  } catch (err) {
    await fsp.unlink(tmpPath).catch(() => undefined);
    throw err;
  }
}

async function readRevisionsInDir(revisionsDir: string): Promise<RevisionRecord[]> {
  let entries: string[];
  try {
    entries = await fsp.readdir(revisionsDir);
  } catch (err: unknown) {
    if (isErrno(err, "ENOENT")) return [];
    throw err;
  }
  const records: RevisionRecord[] = [];
  for (const name of entries) {
    if (!name.endsWith(".json")) continue;
    try {
      const raw = await fsp.readFile(path.join(revisionsDir, name), "utf8");
      const parsed = JSON.parse(raw) as RevisionRecord;
      if (parsed && typeof parsed.revisionId === "string" && typeof parsed.targetPath === "string") {
        records.push(parsed);
      }
    } catch {
      // Ignore corrupt or unrelated JSON files inside revision store.
    }
  }
  return records;
}

async function findRevisionRecordInRoots(
  revisionId: string,
  roots: string[],
  targetPathHint?: string,
): Promise<RevisionRecord | null> {
  if (!/^[A-Za-z0-9_-]+$/.test(revisionId)) {
    return null;
  }
  const candidates: string[] = [];
  if (targetPathHint) {
    candidates.push(path.join(path.dirname(targetPathHint), REVISIONS_DIR_NAME, `${revisionId}.json`));
  }

  for (const metaPath of candidates) {
    try {
      const raw = await fsp.readFile(metaPath, "utf8");
      return JSON.parse(raw) as RevisionRecord;
    } catch {
      // Fall through to root scan.
    }
  }

  const visited = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const dir = queue.shift()!;
    if (visited.has(dir)) continue;
    visited.add(dir);

    const directMeta = path.join(dir, REVISIONS_DIR_NAME, `${revisionId}.json`);
    try {
      const raw = await fsp.readFile(directMeta, "utf8");
      return JSON.parse(raw) as RevisionRecord;
    } catch {
      // Continue traversal.
    }

    let dirents: fs.Dirent[];
    try {
      dirents = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of dirents) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      if (entry.name === REVISIONS_DIR_NAME || entry.name === "node_modules" || entry.name === ".git") {
        continue;
      }
      queue.push(path.join(dir, entry.name));
    }
  }
  return null;
}

export async function listRevisions(targetPath: string, guard: PathGuard): Promise<EditReceipt[]> {
  const canonicalTarget = guard.assertReadable(targetPath);
  const revisionsDir = path.join(path.dirname(canonicalTarget), REVISIONS_DIR_NAME);
  const records = await readRevisionsInDir(revisionsDir);
  return records
    .filter((rec) => resolveCanonicalPath(rec.targetPath) === canonicalTarget)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(({ previousMtimeMs: _ignored, ...receipt }) => receipt);
}

export async function restoreRevision(
  revisionId: string,
  guard: PathGuard,
  targetPathHint?: string,
): Promise<EditReceipt> {
  const canonicalHint = targetPathHint ? guard.assertReadable(targetPathHint) : undefined;
  const record = await findRevisionRecordInRoots(revisionId, guard.getApprovedRoots(), canonicalHint);
  if (!record) {
    throw new RevisionNotFoundError(revisionId);
  }
  const canonicalTarget = guard.assertWritable(record.targetPath);
  if (!record.backupPath) {
    throw new RevisionNotFoundError(
      revisionId,
      `Revision '${revisionId}' was an initial file creation and has no backup snapshot to restore.`,
    );
  }
  const canonicalBackup = guard.assertReadable(record.backupPath);
  const backupBytes = await fsp.readFile(canonicalBackup);
  const backupSha = computeSha256(backupBytes);
  if (record.previousSha256 && backupSha !== record.previousSha256) {
    throw new StaleEditError(
      `Backup snapshot for revision '${revisionId}' failed integrity check.`,
      record.previousSha256,
      backupSha,
    );
  }

  const writer = new SafeDocxWriter(guard);
  return writer.writeAtomic({
    targetPath: canonicalTarget,
    content: backupBytes,
    summary: `Restored revision ${revisionId}`,
    unsupportedWarnings: [],
  });
}

export class SafeDocxWriter {
  constructor(private readonly guard: PathGuard) {}

  getPathGuard(): PathGuard {
    return this.guard;
  }

  async writeAtomic(options: SafeWriteOptions): Promise<EditReceipt> {
    const canonicalTarget = this.guard.assertWritable(options.targetPath);
    const parentDir = path.dirname(canonicalTarget);
    await fsp.mkdir(parentDir, { recursive: true });

    const lock = await acquireFileLock(canonicalTarget, options.lockOptions);
    try {
      const existing = await statFileSnapshot(canonicalTarget);

      if (options.expectedSha256 !== undefined) {
        const actualSha = existing?.sha256 ?? null;
        if (options.expectedSha256 !== actualSha) {
          throw new StaleEditError(
            `Stale-edit check failed for '${canonicalTarget}': file changed on disk since last read.`,
            options.expectedSha256,
            actualSha,
          );
        }
      }
      if (
        options.expectedMtimeMs !== undefined &&
        existing !== null &&
        Math.abs(existing.mtimeMs - options.expectedMtimeMs) > 1
      ) {
        throw new StaleEditError(
          `Stale-edit mtime check failed for '${canonicalTarget}': file modified externally.`,
          options.expectedSha256 ?? null,
          existing.sha256,
        );
      }

      const revisionId = makeRevisionId();
      const revisionsDir = path.join(parentDir, REVISIONS_DIR_NAME);
      await fsp.mkdir(revisionsDir, { recursive: true });

      let backupPath: string | null = null;
      if (existing !== null) {
        const ext = path.extname(canonicalTarget) || ".docx";
        backupPath = path.join(revisionsDir, `${revisionId}.bak${ext}`);
        const originalBytes = await fsp.readFile(canonicalTarget);
        await writeFileAtomically(backupPath, originalBytes);
      }

      const payload = Buffer.isBuffer(options.content) ? options.content : Buffer.from(options.content);
      await writeFileAtomically(canonicalTarget, payload);

      const newSha256 = computeSha256(payload);
      const createdAt = new Date().toISOString();
      const receipt: EditReceipt = {
        targetPath: canonicalTarget,
        backupPath,
        revisionId,
        previousSha256: existing?.sha256 ?? null,
        newSha256,
        createdAt,
        summary: options.summary,
        unsupportedWarnings: [...(options.unsupportedWarnings ?? [])],
      };

      const record: RevisionRecord = {
        ...receipt,
        previousMtimeMs: existing?.mtimeMs ?? null,
      };
      const metaPath = path.join(revisionsDir, `${revisionId}.json`);
      await writeFileAtomically(metaPath, Buffer.from(JSON.stringify(record, null, 2), "utf8"));

      return receipt;
    } finally {
      await lock.release();
    }
  }

  async listRevisions(targetPath: string): Promise<EditReceipt[]> {
    return listRevisions(targetPath, this.guard);
  }

  async restoreRevision(revisionId: string, targetPathHint?: string): Promise<EditReceipt> {
    return restoreRevision(revisionId, this.guard, targetPathHint);
  }
}
