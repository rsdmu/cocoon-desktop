import { textWords } from "../../../i18n/text-editor.js";
import { useT } from "../../../i18n/index.js";
import { IconButton } from "@cocoon/kit";
import type { EditorCore, Tools } from "./core.js";
import { MARKS } from "./model.js";

/** The looks of a word: one button for each mark a text can have. */
export function Marks({ core, tools }: { core: EditorCore; tools: Tools }) {
  const t = useT(textWords);
  return MARKS.map((mark) => (
    <IconButton key={mark} icon={mark} label={t(mark)} keys={`Mod+${mark[0].toUpperCase()}`} pressed={tools[mark]} onPress={() => core.mark(mark)} />
  ));
}
