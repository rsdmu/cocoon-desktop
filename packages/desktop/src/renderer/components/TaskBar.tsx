import React from "react";
import type { TaskShortcut } from "@cocoon/shared";
import type { TranslationDictionary } from "../i18n";

interface TaskBarProps {
  t: TranslationDictionary;
  prompt: string;
  shortcut?: TaskShortcut;
  isRunning: boolean;
  onPromptChange: (value: string) => void;
  onShortcutToggle: (shortcut: TaskShortcut) => void;
  onRun: () => void;
  onCancel: () => void;
}

const SHORTCUT_ITEMS: Array<{
  id: TaskShortcut;
  labelKey: keyof TranslationDictionary;
}> = [
  { id: "email", labelKey: "shortcutEmail" },
  { id: "word", labelKey: "shortcutWord" },
  { id: "excel", labelKey: "shortcutExcel" },
  { id: "powerpoint", labelKey: "shortcutPowerPoint" },
  { id: "documents", labelKey: "shortcutDocuments" },
];

export const TaskBar: React.FC<TaskBarProps> = ({
  t,
  prompt,
  shortcut,
  isRunning,
  onPromptChange,
  onShortcutToggle,
  onRun,
  onCancel,
}) => {
  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !isRunning) {
      event.preventDefault();
      onRun();
    }
  };

  return (
    <section className="card task-bar" aria-label={t.promptLabel}>
      <label htmlFor="cocoon-task-prompt" className="field-label">
        {t.promptLabel}
      </label>

      <textarea
        id="cocoon-task-prompt"
        className="prompt-textarea"
        rows={3}
        value={prompt}
        onChange={(e) => onPromptChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={t.promptPlaceholder}
        disabled={isRunning}
      />

      <div className="task-controls-row">
        <div
          className="shortcut-chips"
          role="group"
          aria-label={t.shortcutsLabel}
        >
          {SHORTCUT_ITEMS.map((item) => {
            const active = shortcut === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`chip ${active ? "chip-active" : ""}`}
                aria-pressed={active}
                onClick={() => onShortcutToggle(item.id)}
                disabled={isRunning}
              >
                {t[item.labelKey]}
              </button>
            );
          })}
        </div>

        <div className="task-run-actions">
          {isRunning ? (
            <button
              type="button"
              className="btn btn-danger-outline"
              onClick={onCancel}
            >
              {t.cancelButton}
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={onRun}
            disabled={isRunning || !prompt.trim()}
          >
            {isRunning ? t.runningButton : t.runButton}
          </button>
        </div>
      </div>
    </section>
  );
};
