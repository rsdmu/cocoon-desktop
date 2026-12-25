import type { PluginCommand, Selection } from "@cocoon/shared";
import { Chip } from "@cocoon/kit";
import { composerWords } from "../../../i18n/composer.js";
import { useSay, useT } from "../../../i18n/index.js";
import { excerpt, iconOf } from "./choices.js";
import type { DraftItem } from "./drafts.js";

interface ChipsProps {
  command: PluginCommand | null;
  selection: Selection | null;
  items: DraftItem[];
  /** The words are on their way: nothing can be taken away. */
  still: boolean;
  onDropCommand: () => void;
  onDropSelection: () => void;
  onRemove: (item: DraftItem) => void;
  onRetry: (item: DraftItem) => void;
}

/** What goes with the words: the command, what is selected on the work, the files. */
export function Chips({ command, selection, items, still, onDropCommand, onDropSelection, onRemove, onRetry }: ChipsProps) {
  const t = useT(composerWords);
  const say = useSay();
  const failed = items.filter((item) => item.error);
  if (!command && !selection && !items.length) return null;

  const about = selection && (selection.range
    ? t(selection.range.a1.includes(":") ? "aboutRange" : "aboutCell", { range: selection.range.a1 })
    : selection.text.trim() ? t("about", { text: excerpt(selection.text) }) : t("aboutSlide"));

  return (
    <>
      <ul className="ch-chips" aria-label={t("attachments")}>
        {command && (
          <li>
            <Chip label={say(command.title)} icon="slash" tone="accent" data-testid="composer-command"
              onRemove={still ? undefined : onDropCommand} removeLabel={t("remove")} />
          </li>
        )}
        {about && (
          <li>
            <Chip label={about} icon="quote" onRemove={still ? undefined : onDropSelection} removeLabel={t("aboutRemove")} data-testid="composer-selection" />
          </li>
        )}
        {items.map((item) => (
          <li key={item.key}>
            <Chip
              label={item.part === undefined ? item.name : t("uploading", { name: item.name, part: Math.round(item.part * 100) })}
              icon={item.error ? "warning" : iconOf(item.attachment)}
              tone={item.error ? "danger" : "plain"}
              onPress={item.error && item.file && !still ? () => onRetry(item) : undefined}
              onRemove={still ? undefined : () => onRemove(item)}
              removeLabel={t("remove")}
              data-testid="composer-item"
            />
          </li>
        ))}
      </ul>
      {failed.length > 0 && (
        <div className="ch-refusal" role="alert">
          {failed.map((item) => <p key={item.key}>{t("uploadFailed", { name: item.name, why: say(item.error!) })}</p>)}
        </div>
      )}
    </>
  );
}
