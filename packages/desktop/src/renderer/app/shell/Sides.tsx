import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { IconButton } from "@cocoon/kit";
import { go } from "../areas.js";
import type { Side } from "./changed.js";

interface SidesProps {
  side: Side;
  /** The hidden side that changed since it was seen. */
  moved: Side | null;
  /** A paired phone has one conversation and no home. */
  home: boolean;
  onSide: (side: Side) => void;
}

/** The foot of a phone: the work or the conversation, and a mark on the one that moved unseen. */
export function Sides({ side, moved, home, onSide }: SidesProps) {
  const t = useT(shellWords);
  const both = [["canvas", t("work")], ["chat", t("conversation")]] as const;
  return (
    <div className="sh-foot">
      {home && <IconButton icon="back" label={t("back")} onPress={() => go({ page: "home" })} />}
      <div className="sh-sides" role="group" aria-label={t("sides")}>
        {both.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={side === id} onClick={() => onSide(id)}>
            {label}
            {moved === id && <span className="sh-moved">{t("changed")}</span>}
          </button>
        ))}
      </div>
      <p className="sh-read" role="status">{moved ? t(moved === "canvas" ? "changedWork" : "changedChat") : ""}</p>
    </div>
  );
}
