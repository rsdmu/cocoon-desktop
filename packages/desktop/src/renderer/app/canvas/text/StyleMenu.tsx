import type { ReactNode, Ref } from "react";
import { textWords } from "../../../i18n/text-editor.js";
import { useT } from "../../../i18n/index.js";
import { Menu, type IconName, type MenuProps } from "@cocoon/kit";
import type { EditorCore, Tools } from "./core.js";
import { STYLE_KEYS } from "./input.js";
import { setAlign, setStyle, type Align, type Edit, type StyleId } from "./model.js";

const STYLES: StyleId[] = ["paragraph", "h1", "h2", "h3", "bullets", "numbers", "quote"];
const ALIGNS: Array<[Align, IconName]> = [["left", "align-left"], ["center", "align-center"], ["right", "align-right"]];

interface Props {
  core: EditorCore;
  tools: Tools;
  side: MenuProps["side"];
  trigger: (props: { ref: Ref<HTMLButtonElement>; onPress: () => void; expanded: boolean; name: string | null }) => ReactNode;
}

/** An act on the place of the caret; on the last block while the text was never entered. */
export function actAt(core: EditorCore, make: () => Edit | null): void {
  if (!core.sel) core.selectBlock(core.blocks[core.blocks.length - 1].id);
  core.commit(make(), { step: true });
}

/** What the block is, and where it leans: one menu, in the rail and on the selection. */
export function StyleMenu({ core, tools, side, trigger }: Props) {
  const t = useT(textWords);
  // The menu gives the focus back to its button first; then the caret goes back in the text.
  const later = (make: () => Edit | null) => () => void window.setTimeout(() => actAt(core, make), 0);
  return (
    <Menu
      label={t("style")}
      side={side}
      items={[
        ...STYLES.map((id) => ({ id, label: t(id), keys: STYLE_KEYS.find(([, one]) => one === id)?.[0], checked: tools.style === id, onPress: later(() => setStyle(core.blocks, core.sel!, id)) })),
        { id: "line", kind: "line" as const },
        ...ALIGNS.map(([id, icon]) => ({ id, icon, label: t(id), checked: tools.align === id, onPress: later(() => setAlign(core.blocks, core.sel!, id)) })),
      ]}
      trigger={(own) => trigger({ ...own, name: tools.style ? t(tools.style) : null })}
    />
  );
}
