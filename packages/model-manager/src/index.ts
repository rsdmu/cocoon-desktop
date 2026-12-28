export {
  ChecksumMismatchError,
  failureOf,
  ManifestValidationError,
  ModelDownloadError,
  ModelRollbackError,
} from "./types.js";

export type {
  ActiveModelState,
  DownloadOptions,
  DownloadProgress,
  FineTunedCheckpointSpec,
  InstalledModelFile,
  InstalledModelRecord,
  ManifestCompatibility,
  ModelFileRole,
  ModelFileSpec,
  ModelRollbackRecord,
  ModelRollbackResult,
  ModelTierEntry,
  ModelVariantSpec,
  VersionedModelManifest,
} from "./types.js";

export {
  ALLOWED_PERMISSIVE_LICENSES,
  assertPermissiveLicense,
  assertSafeFilename,
  findVariantInManifest,
  isValidSha256,
  loadModelManifest,
  mergeCustomManifest,
  resolveDefaultManifestPath,
  validateFineTunedCheckpointSpec,
  validateModelManifest,
} from "./manifestStore.js";

export {
  bytesKept,
  computeFileSha256,
  downloadVariant,
  downloadVerifiedFile,
  verifyFileSha256,
} from "./downloader.js";

export { tuningFor, tuningOn, untuned } from "./tuning.js";

export {
  ModelRegistryStore,
  type ActivateVariantMetadata,
  type LocalCheckpointFilesInput,
  type RegisterCheckpointOptions,
} from "./rollbackManager.js";
