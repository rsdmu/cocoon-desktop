import type { DocOp } from "@cocoon/shared";
import { actions } from "../../../client/store.js";
import type { Step } from "../../../client/types.js";
import { textWords } from "../../../i18n/text-editor.js";
import { useT } from "../../../i18n/index.js";
import { useNarrow } from "@cocoon/kit";
import type { EditorProps } from "../../areas.js";
import { useZoom } from "../context.js";
import { BlocksEditor } from "./BlocksEditor.js";

/** A sheet of paper on the canvas. It scrolls under the glass and is written in directly. */
export function TextEditor({ doc, sessionId, changeSets, readOnly }: EditorProps) {
  const t = useT(textWords);
  const { zoom } = useZoom();
  const narrow = useNarrow();
  if (doc.content.kind !== "text") return null;
  // A failure is said by the store, which keeps the words.
  const edit = (ops: DocOp[], step: Step = false) => void actions.edit(doc.id, ops, { step }).catch(() => undefined);
  return (
    <div className="cv-desk" data-scroll="">
      <article className="cv-paper" style={zoom === 1 ? undefined : { zoom }} data-narrow={narrow || undefined}>
        <BlocksEditor
          docId={doc.id} sessionId={sessionId} blocks={doc.content.blocks} onOps={edit} changeSets={changeSets}
          readOnly={readOnly} label={t("text", { title: doc.title })}
        />
      </article>
    </div>
  );
}
