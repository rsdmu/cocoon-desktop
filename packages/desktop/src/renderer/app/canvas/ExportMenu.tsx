import type { RefObject } from "react";
import type { CanvasDoc } from "@cocoon/shared";
import { useMe, useStore } from "../../client/store.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useT } from "../../i18n/index.js";
import { IconButton, Menu, type MenuItem } from "@cocoon/kit";
import type { Saving } from "./useSaving.js";
import { exportsOf, NATIVE_FORMAT } from "./work.js";

interface Props {
  doc: CanvasDoc;
  saving: Saving;
  /** What is done to the work itself, first in the menu. */
  before: MenuItem[];
  /** What is done to all of it, the requests too: last. */
  whole: MenuItem[];
  canEdit: boolean;
  moreRef: RefObject<HTMLButtonElement | null>;
  onNew: () => void;
  onReveal: (path: string) => void;
  onClose: () => void;
}

/** « More »: every other way out of the work. */
export function ExportMenu({ doc, saving, before, whole, canEdit, moreRef, onNew, onReveal, onClose }: Props) {
  const t = useT(canvasWords);
  const canReveal = useStore((s) => s.app?.host.reveal ?? false);
  const path = doc.savedPath ?? doc.sourcePath;
  const kind = doc.content.kind;
  // On this computer « Save a copy » already writes the usual format.
  const me = useMe();
  const saves = me.kind === "desktop" && canEdit;
  // A phone given one document has no other to make, open or go back to.
  const others = canEdit && me.scope.docId === null;

  const items: MenuItem[] = [...before];
  if (before.length) items.push({ id: "l0", kind: "line" });
  const ways = exportsOf(kind).filter((way) => !saves || way.format !== NATIVE_FORMAT[kind]);
  if (ways.length) {
    items.push({ id: "t", kind: "title", label: t("exportAs") });
    for (const way of ways) {
      const name = t(`x_${way.id}` as "x_docx");
      items.push({ id: way.id, label: name, icon: "download", onPress: () => saving.exportAs(way, name) });
    }
    items.push({ id: "l1", kind: "line" });
  }
  items.push({ id: "print", label: t("print"), icon: "print", onPress: saving.print });
  if (path && canReveal) items.push({ id: "reveal", label: t("reveal"), icon: "folder", onPress: () => onReveal(path) });
  if (others) {
    items.push(
      { id: "l2", kind: "line" },
      { id: "new", label: t("newOrOpen"), icon: "add", onPress: onNew },
      { id: "close", label: t("close"), icon: "close", onPress: onClose },
    );
  }
  if (whole.length) items.push({ id: "l3", kind: "line" }, ...whole);
  return (
    <Menu
      label={t("more")}
      items={items}
      side="bottom-end"
      trigger={({ ref, onPress, expanded }) => (
        <IconButton
          ref={(node) => {
            moreRef.current = node;
            if (typeof ref === "function") return ref(node);
            if (ref) ref.current = node;
          }}
          icon="more" 
          label={t("more")}
          expanded={expanded}
          onPress={onPress}
          data-testid="cv-more"
        />
      )}
    />
  );
}
