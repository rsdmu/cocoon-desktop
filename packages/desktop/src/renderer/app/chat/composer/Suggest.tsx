import { useEffect } from "react";
import { Icon, Popover } from "@cocoon/kit";
import type { Group, Option } from "./choices.js";

interface SuggestProps {
  id: string;
  open: boolean;
  label: string;
  anchor: DOMRect | null;
  groups: Group[];
  /** The id of the option the keyboard is on. */
  active: string | null;
  empty: string | null;
  onActive: (id: string) => void;
  onChoose: (option: Option) => void;
  onClose: () => void;
}

export const optionId = (listId: string, id: string): string => `${listId}-${id.replace(/[^\w-]/g, "_")}`;

/** The list under the caret. The focus never leaves the field: it names the option it is on. */
export function Suggest({ id, open, label, anchor, groups, active, empty, onActive, onChoose, onClose }: SuggestProps) {
  useEffect(() => {
    if (open && active) document.getElementById(optionId(id, active))?.scrollIntoView?.({ block: "nearest" });
  }, [open, active, id]);

  return (
    <Popover open={open} onClose={onClose} anchor={anchor} label={label} side="top-start" passive className="ch-suggest">
      {empty && <p className="ch-suggest-empty">{empty}</p>}
      {/* A press must not take the focus from the field. */}
      <div id={id} role="listbox" aria-label={label} onMouseDown={(event) => event.preventDefault()}>
        {groups.map((group) => (
          <div key={group.id} role="group" aria-label={group.label || undefined} className="ch-suggest-group">
            {group.label && <div className="ch-suggest-title" aria-hidden="true">{group.label}</div>}
            {group.options.map((option) => (
              <div
                key={option.id}
                id={optionId(id, option.id)}
                role="option"
                aria-selected={option.id === active}
                className="ch-option"
                onMouseMove={() => option.id !== active && onActive(option.id)}
                onClick={() => onChoose(option)}
              >
                <Icon name={option.icon} />
                <span className="ch-option-words">
                  <span className="ch-option-name">{option.label}</span>
                  {option.line && <span className="ch-option-line">{option.line}</span>}
                </span>
                {option.hint && <span className="ch-option-hint">{option.hint}</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
    </Popover>
  );
}
