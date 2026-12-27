import type { Settings } from "@cocoon/shared";
import { matchKeys, isComposing } from "@cocoon/kit";

/**
 * The acts of the whole window: from the keyboard, from the menu of the system, from a button.
 * The last one who listens answers first; the first who answers `true` ends it.
 */
const FROM_KEYS = [
  "newSession", "open", "save", "undo", "redo", "acceptChange", "rejectChange", "focusChat", "focusCanvas", "search",
] as const;
const COMMANDS = [...FROM_KEYS, "shortcuts", "settings", "home"] as const;
export type Command = (typeof COMMANDS)[number];

type Answer = (command: Command) => boolean;
const answers: Answer[] = [];

export function answerCommands(answer: Answer): () => void {
  answers.push(answer);
  return () => {
    const at = answers.indexOf(answer);
    if (at >= 0) answers.splice(at, 1);
  };
}

export function runCommand(command: Command): boolean {
  return [...answers].reverse().some((answer) => answer(command));
}

const writing = (at: EventTarget | null) =>
  at instanceof HTMLElement && (at.isContentEditable || at.matches("input, textarea, select, [role='textbox']"));

/** Under an open dialog nothing may move. An approval that waits in the conversation closes nothing: one may still save. */
const asking = () => !!document.querySelector("[aria-modal='true']");

/** What a page or an editor already answered is left alone; so are the keys of a word being composed. */
export function pressed(event: KeyboardEvent, shortcuts: Settings["shortcuts"]): void {
  if (event.defaultPrevented || isComposing(event) || asking()) return;
  if (!writing(event.target) && matchKeys(event, "?")) {
    event.preventDefault();
    runCommand("shortcuts");
    return;
  }
  const command = FROM_KEYS.find((id) => shortcuts[id] && matchKeys(event, shortcuts[id]));
  if (!command) return;
  const again = event.repeat && command !== "undo" && command !== "redo";
  // Not answered, the browser keeps its own act (undo in a field, search), but never offers to save the page.
  if (again || runCommand(command) || command === "save") event.preventDefault();
}

export function fromHost(word: string): void {
  const command = COMMANDS.find((id) => id === word);
  if (command && !asking()) runCommand(command);
}
