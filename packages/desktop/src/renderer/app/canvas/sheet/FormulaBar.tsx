import { useId, useState, type ReactNode } from "react";
import { IconButton } from "@cocoon/kit";
import type { T } from "@cocoon/kit";
import type { SheetWord } from "../../../i18n/sheet-editor.js";
import type { FunctionHelp } from "./functions.js";
import { LAST_CELL, fits, readRange, type Range } from "./range.js";

interface FormulaBarProps {
  name: string;
  t: T<SheetWord>;
  editing: boolean;
  help: { id: string; items: FunctionHelp[]; index: number } | null;
  /** The field itself. */
  children: ReactNode;
  /** They give way to « enter » and « cancel » while something is typed. */
  tools: ReactNode;
  onGo: (range: Range) => void;
  onAccept: () => void;
  onCancel: () => void;
  onFunction: (index: number) => void;
  /** The colour of the cell in a word, for who has no pointer to rest on it. The grid reads it out. */
  colour?: string;
  /** The file its value was read in, and the way there. */
  source?: { place: string; onOpen: () => void };
}

const inSight = (item: HTMLElement | null) => item?.scrollIntoView?.({ block: "nearest" });

/** One line: the cell's name, what it holds, the tools; and the functions that fit what is being typed. */
export function FormulaBar({ name, colour, source, t, editing, help, children, tools, onGo, onAccept, onCancel, onFunction }: FormulaBarProps) {
  const [goTo, setGoTo] = useState<string | null>(null);
  /** Why one cannot go there: it names no cell, or one past the end of every sheet. */
  const [lost, setLost] = useState<"rangeBad" | "cellPast" | null>(null);
  const nameId = useId();
  return (
    <div className="csh-formula">
      <input
        id={nameId} className="csh-name" data-long={(goTo ?? name).length > 5 || undefined} aria-label={t("cellName")} value={goTo ?? name} spellCheck={false} autoComplete="off" aria-invalid={lost !== null || undefined}
        onFocus={(e) => { setGoTo(name); e.currentTarget.select(); }} onBlur={() => { setGoTo(null); setLost(null); }}
        onChange={(e) => { setGoTo(e.target.value.toUpperCase()); setLost(null); }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            const range = readRange(goTo ?? "");
            if (range && fits(range)) onGo(range);
            else setLost(range ? "cellPast" : "rangeBad");
          }
          if (e.key === "Escape") e.currentTarget.blur();
        }}
      />
      {lost && <div className="csh-tip csh-lost" role="alert">{t(lost, { cell: LAST_CELL })}</div>}
      {children}
      {colour && !editing && <span className="csh-colour" aria-hidden="true">{colour}</span>}
      {source && !editing && <IconButton icon="file" label={t("readIn", { place: source.place })} onPress={source.onOpen} />}
      {editing ? (
        <div className="csh-tools">
          <IconButton icon="close" label={t("cancel")} keys="Escape" onPress={onCancel} />
          <IconButton icon="check" label={t("accept")} keys="Enter" onPress={onAccept} />
        </div>
      ) : tools}
      {help && (
        <ul id={help.id} className="csh-functions" role="listbox" aria-label={t("functions")}>
          {help.items.map((item, i) => (
            <li
              key={item.name} id={`${help.id}-${i}`} role="option" aria-selected={i === help.index}
              // The one chosen with the arrows stays in sight.
              ref={i === help.index ? inSight : undefined}
              onPointerDown={(e) => { e.preventDefault(); onFunction(i); }}
            >
              <b>{item.name}</b><span>({item.args.replace(/ (?=…)/g, "\u00a0")})</span><small>{item.line}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
