import { useEffect, type ComponentType } from "react";
import type { DocKind } from "@cocoon/shared";
import { canvasWords } from "../../i18n/canvas.js";
import { useT } from "../../i18n/index.js";
import { IconButton } from "@cocoon/kit";
import type { EditorProps } from "../areas.js";
import { area } from "../shell/Boundary.js";
import { useZoom, ZOOM_MAX, ZOOM_MIN } from "./context.js";
import "./Frame.css";

type Held = EditorProps & { onReady: (docId: string) => void };

/** Tells when the editor really stands there: a place to show asked before would be lost. */
function ready(Editor: ComponentType<EditorProps>): ComponentType<Held> {
  return function Ready({ onReady, ...editor }: Held) {
    const { id } = editor.doc;
    useEffect(() => onReady(id), [id, onReady]);
    return <Editor {...editor} />;
  };
}

/** Each editor is read when a work of its kind is first shown; one that breaks leaves the frame. */
const EDITORS: Record<DocKind, ComponentType<Held>> = {
  text: area<Held>(async () => ready((await import("./text/TextEditor.js")).TextEditor)),
  sheet: area<Held>(async () => ready((await import("./sheet/SheetEditor.js")).SheetEditor)),
  slides: area<Held>(async () => ready((await import("./slides/SlidesEditor.js")).SlidesEditor)),
  email: area<Held>(async () => ready((await import("./email/EmailEditor.js")).EmailEditor)),
  source: area<Held>(async () => ready((await import("./source/SourceViewer.js")).SourceViewer)),
};

export function Frame(props: Held) {
  const Editor = EDITORS[props.doc.content.kind];
  return <Editor key={props.doc.id} {...props} />;
}

const STEP = 0.1;

/** There while it is asked for, or while the size is not the real one. */
export function ZoomPane({ onLeave }: { onLeave: () => void }) {
  const t = useT(canvasWords);
  const { zoom, setZoom } = useZoom();
  const percent = Math.round(zoom * 100);
  const by = (step: number) => setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round((zoom + step) * 10) / 10)));
  const real = () => {
    setZoom(1);
    onLeave();
  };
  return (
    <div className="cv-pane cv-zoom" role="group" aria-label={t("zoom")}>
      <IconButton icon="minus" label={t("zoomOut")} why={zoom <= ZOOM_MIN ? `${percent} %` : undefined} onPress={() => by(-STEP)} />
      <button type="button" className="cv-measure" title={t("zoomReset")} aria-label={`${t("zoomReset")}, ${percent} %`} onClick={real}>
        {percent} %
      </button>
      <IconButton icon="add" label={t("zoomIn")} why={zoom >= ZOOM_MAX ? `${percent} %` : undefined} onPress={() => by(STEP)} />
    </div>
  );
}
