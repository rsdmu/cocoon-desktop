import fs from "node:fs";
import type { InstalledModelFile, ModelFileSpec } from "./types.js";

const isTuning = (file: Pick<ModelFileSpec, "role">): boolean => file.role === "tuning";

/** A version as its maker published it: without what the model learned for Cocoon, a small file beside it. */
export const untuned = <T extends { files: ReadonlyArray<Pick<ModelFileSpec, "role">> }>(version: T): T => ({
  ...version,
  files: version.files.filter((file) => !isTuning(file)),
});

/** What a version learned for Cocoon, by the manifest. */
export const tuningFor = (version: { files: readonly ModelFileSpec[] }): ModelFileSpec | undefined => version.files.find(isTuning);

/** The same, on this disk. A file cut short or taken away is as if it had never come: the model works without it. */
export function tuningOn(files: readonly InstalledModelFile[]): InstalledModelFile | undefined {
  const file = files.find(isTuning);
  return file && fs.statSync(file.path, { throwIfNoEntry: false })?.size === file.sizeBytes ? file : undefined;
}
