import type { Attachment } from "@cocoon/shared";
import { Aborted, orStop, type Run } from "./run.js";
import { lookAhead } from "./waiting.js";
import { STEP } from "./words.js";

/** « Translate this file »: it opens on the left, and the changes are proposed there. */
export async function openAttached(run: Run, file: Attachment): Promise<boolean> {
  if ((file.kind !== "file" && file.kind !== "upload") || run.device.scope.docId) return false;
  const step = run.live.step("read", STEP.reading(file.name));
  try {
    run.doc = await orStop(run.signal, run.deps.docs.open(run.session.id, file.kind === "file" ? { path: file.path } : { uploadId: file.uploadId }));
    lookAhead(run);
    run.input = { ...run.input, attachments: (run.input.attachments ?? []).filter((a) => a !== file) };
    run.live.mark(step, "done");
    return true;
  } catch (error) {
    if (error instanceof Aborted) throw error;
    // The answer reads it again and says plainly why it could not.
    run.live.mark(step, "failed");
    return false;
  }
}
