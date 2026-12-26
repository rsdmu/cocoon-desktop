import { newId, type DocOp } from "@cocoon/shared";
import { GatewayError, type Images, type Vault } from "../ports.js";
import type { DocRecord } from "./record.js";
import type { Uploads } from "./uploads.js";
import { blocksOf } from "./view.js";
import { WORDS } from "./words.js";

/** Keeps the bytes of an image with the document. The caller stores the record. */
export function keepAsset(vault: Vault, record: DocRecord, asset: { id: string; mime: string; bytes: Buffer }): void {
  const name = `docassets/${record.id}-${newId("a")}`;
  vault.writeBytes(name, asset.bytes);
  record.assets[asset.id] = { name, mime: asset.mime };
}

/** The first bytes say what an image is; its name and what the browser said do not count. */
function imageMime(bytes: Buffer): string | null {
  const head = bytes.toString("latin1", 0, 12);
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (head.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (head.startsWith("GIF87a") || head.startsWith("GIF89a")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return "image/webp";
  return null;
}

/** An editor names a new image by its upload: it becomes an asset of the document. All are checked before one is kept. */
export function adoptImages(vault: Vault, uploads: Uploads, record: DocRecord, ops: DocOp[]): void {
  // An image Word could not send has no asset, yet its caption can still be edited.
  const present = new Set(blocksOf(record.present.content).map((b) => (b.type === "image" ? b.assetId : null)));
  const found = new Map<string, { mime: string; bytes: Buffer }>();
  for (const op of ops) {
    if ((op.op !== "insert_block" && op.op !== "replace_block") || op.block.type !== "image") continue;
    const { assetId } = op.block;
    if (Object.hasOwn(record.assets, assetId) || present.has(assetId) || found.has(assetId)) continue;
    const { bytes } = uploads.get(assetId);
    const mime = imageMime(bytes);
    if (!mime) throw new GatewayError("unsupported", WORDS.notImage);
    found.set(assetId, { mime, bytes });
  }
  for (const [id, image] of found) keepAsset(vault, record, { id, ...image });
}

/** The images kept with a document, for the files made from it: those of the file it came from, and those added since. */
export const imagesOf = (vault: Vault, record: DocRecord): Images => (assetId) => {
  const kept = Object.hasOwn(record.assets, assetId) ? record.assets[assetId]! : null;
  const bytes = kept && vault.readBytes(kept.name);
  return bytes ? { bytes, mime: kept.mime } : null;
};

/** The bytes of the PDF or the image that a document was opened from. */
export const originalOf = (vault: Vault, record: DocRecord): Buffer | null => (record.hasSource ? vault.readBytes(`docsource/${record.id}`) : null);

/** An editor shows a new image before its edit is written here: until then the upload answers. */
export function readAsset(vault: Vault, uploads: Uploads, record: DocRecord, assetId: string): { bytes: Buffer; mime: string } {
  const missing = new GatewayError("not_found", WORDS.assetMissing);
  if (Object.hasOwn(record.assets, assetId)) {
    const image = imagesOf(vault, record)(assetId);
    if (!image) throw missing;
    return image;
  }
  if (!uploads.has(assetId)) throw missing;
  const { bytes } = uploads.get(assetId);
  const mime = imageMime(bytes);
  if (!mime) throw missing;
  return { bytes, mime };
}
