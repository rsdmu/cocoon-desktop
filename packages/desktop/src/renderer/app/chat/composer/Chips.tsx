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
  /** The conversation has no memory. */
  noMemory: boolean;
  /** The words are on their way: nothing can be taken away. */
  still: boolean;
  onDropCommand: () => void;
  onDropSelection: () => void;
  /** Not when it has begun: it stays so. */
  onMemory?: () => void;
  onRemove: (item: DraftItem) => void;
  onRetry: (item: DraftItem) => void;
  onRemoveAll: () => void;
}

/** From here on some may be out of sight: how many there are is said first. */
const COUNTED = 6;

/** What goes with the words: the command, what is selected on the work, the files. */
export function Chips({ command, selection, items, noMemory, still, onDropCommand, onDropSelection, onMemory, onRemove, onRetry, onRemoveAll }: ChipsProps) {
  const t = useT(composerWords);
  const say = useSay();
  /** The names of what failed, by reason: ten files refused for one reason are one line. */
  const failed = new Map<string, string[]>();
  for (const { name, error } of items) if (error) failed.set(say(error), [...(failed.get(say(error)) ?? []), name]);
  if (!command && !selection && !items.length && !noMemory) return null;

  const about = selection && (selection.range
    ? t(selection.range.a1.includes(":") ? "aboutRange" : "aboutCell", { range: selection.range.a1 })
    : selection.text.trim() ? t("about", { text: excerpt(selection.text) }) : t("aboutSlide"));

  return (
    <>
      <ul className="ch-chips" aria-label={t("attachments")}>
        {noMemory && <li><Chip label={t("withoutMemory")} onRemove={still ? undefined : onMemory} removeLabel={t("remove")} data-testid="composer-memory" /></li>}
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
        {items.length >= COUNTED && (
          <li>
            <Chip label={t("many", { n: items.length })} tone="accent" onRemove={still ? undefined : onRemoveAll} removeLabel={t("removeAll")} data-testid="composer-count" />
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
      {failed.size > 0 && (
        <div className="ch-refusal" role="alert">
          {[...failed].map(([why, names]) => <p key={why}>{t("uploadFailed", { name: names.join(", "), why })}</p>)}
        </div>
      )}
    </>
  );
}
