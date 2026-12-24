import type { DocSummary } from "@cocoon/shared";
import { canvasWords } from "../../i18n/canvas.js";
import { useT } from "../../i18n/index.js";
import { IconButton, Menu, type MenuItem } from "@cocoon/kit";
import { KIND_ICON } from "./work.js";

/** The works open in this conversation, behind the name. One alone needs no choice. */
export function DocTabs({ docs, activeId, onChoose }: { docs: DocSummary[]; activeId: string; onChoose: (id: string) => void }) {
  const t = useT(canvasWords);
  if (docs.length < 2) return null;
  const items: MenuItem[] = docs.map((doc) => ({
    id: doc.id,
    label: doc.title || t("untitled"),
    icon: KIND_ICON[doc.kind],
    hint: t(`kind_${doc.kind}`),
    checked: doc.id === activeId,
    onPress: () => onChoose(doc.id),
  }));
  return (
    <Menu
      label={t("works")}
      items={items}
      side="bottom-start"
      trigger={({ ref, onPress, expanded }) => (
        <IconButton ref={ref} icon="chevron-down" label={t("works")} expanded={expanded} onPress={onPress} data-testid="cv-works" />
      )}
    />
  );
}
