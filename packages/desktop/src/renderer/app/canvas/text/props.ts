import type { Block, ChangeSet, DocOp } from "@cocoon/shared";
import type { Step } from "../../../client/types.js";

/**
 * Blocks of words that a person writes in: the body of a document, of an email.
 * `import { BlocksEditor } from "../text/BlocksEditor.js"`
 */
export interface BlocksEditorProps {
  docId: string;
  blocks: Block[];
  /** The changes made by hand, 400 ms after the last letter and when the editor loses the focus. */
  onOps: (ops: DocOp[], step: Step) => void;
  /** Every proposal on the document; those on blocks are drawn where they stand. */
  changeSets: ChangeSet[];
  readOnly: boolean;
  /** The name of the text, for a screen reader. */
  label: string;
  /** Inside another sheet (an email): no paper, no margins and no word count of its own. */
  compact?: boolean;
  /** With it, « Shorten » and « Clearer » are asked at once; else they are written in the composer. */
  sessionId?: string;
  /** Shown while there is not one word. */
  placeholder?: string;
}
