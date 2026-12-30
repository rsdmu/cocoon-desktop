import type { Vault } from "@cocoon/gateway";
import type { EditReceipt } from "@cocoon/shared";
import { normalizePath } from "./permissions.js";

const FOLDER = "receipts";

/**
 * What was saved, where and when. Sealed: the title of a letter and the name of a folder say a lot. One stays as
 * long as it serves: to bring back the file that was there, or to know the file that Cocoon wrote last for a document.
 */
export class Receipts {
  private readonly held = new Map<string, EditReceipt>();

  /** `older`: those of the first versions, in clear beside the permissions. */
  constructor(private readonly vault: Vault, older: EditReceipt[] = []) {
    for (const name of vault.list(FOLDER)) {
      const receipt = vault.read<EditReceipt>(name);
      if (receipt) this.held.set(receipt.revisionId, receipt);
    }
    for (const receipt of older) this.record(receipt);
  }

  record(receipt: EditReceipt): void {
    this.held.set(receipt.revisionId, { ...receipt });
    this.vault.write(nameOf(receipt.revisionId), receipt);
  }

  get(revisionId: string): EditReceipt | undefined {
    const found = this.held.get(revisionId);
    return found && { ...found };
  }

  /** Those of one file, the last one first. */
  of(targetPath: string): EditReceipt[] {
    const normalized = normalizePath(targetPath);
    return [...this.held.values()]
      .filter((receipt) => normalizePath(receipt.targetPath) === normalized)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((receipt) => ({ ...receipt }));
  }

  /** `kept`: the revisions that can be restored. `named`: the files that a stored document was opened from or saved to. */
  tidy(kept: Set<string>, named: Set<string>): void {
    const last = new Set([...named].flatMap((file) => this.of(file).slice(0, 1).map(({ revisionId }) => revisionId)));
    for (const revisionId of [...this.held.keys()]) {
      if (kept.has(revisionId) || last.has(revisionId)) continue;
      this.held.delete(revisionId);
      this.vault.remove(nameOf(revisionId));
    }
  }
}

/** Earlier versions wrote the name of the file in the revision: it can hold signs that a record cannot. */
const nameOf = (revisionId: string): string => `${FOLDER}/${/^[a-z]+-\d+(?:-[0-9a-f]{8})?$/.test(revisionId) ? revisionId : Buffer.from(revisionId).toString("hex").slice(0, 120)}`;
