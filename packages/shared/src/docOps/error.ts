export type DocOpReason =
  /** The block, sheet or slide is not there any more. */
  | "not_found"
  /** An id or a sheet name is taken. */
  | "duplicate"
  /** The op does not fit this kind of document. */
  | "wrong_kind"
  /** The last sheet cannot go. */
  | "last"
  /** A field is missing or wrong. */
  | "invalid"
  | "too_large";

/** `message` is for a log. The person reads the words chosen for `reason`. */
export class DocOpError extends Error {
  constructor(readonly reason: DocOpReason, message: string) {
    super(message);
    this.name = "DocOpError";
  }
}
