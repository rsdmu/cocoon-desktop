import { useMemo, useState, type KeyboardEvent } from "react";
import type { Attachment, ConnectorId, FileGrant } from "@cocoon/shared";
import { composerWords } from "../../../i18n/composer.js";
import { useSay, useT } from "../../../i18n/index.js";
import { go } from "../../areas.js";
import { commandGroups, mentionGroups, type Option } from "./choices.js";
import { changeDraft, readDraft } from "./drafts.js";
import { withoutTrigger } from "./trigger.js";
import type { Around } from "./useAround.js";
import type { ComposerField } from "./useField.js";
import { step, useSuggest } from "./useSuggest.js";

const NO_GRANTS: FileGrant[] = [];

interface ListsInput {
  key: string;
  around: Around;
  words: ComposerField;
  still: boolean;
  add: (attachment: Attachment) => void;
  pick: (kind: "file" | "folder") => Promise<void>;
}

/** « @ » and « / »: what each list holds, the keys that walk it, and what a choice does. */
export function useLists({ key, around, words, still, add, pick }: ListsInput) {
  const t = useT(composerWords);
  const say = useSay();
  const [picker, setPicker] = useState<ConnectorId | null>(null);
  const suggest = useSuggest(words.field);
  const sign = suggest.trigger?.kind ?? null;
  const query = suggest.trigger?.query ?? "";
  const { docs, grants = NO_GRANTS, connectors, plugins, kind, nativePicker } = around;

  const groups = useMemo(() => {
    if (sign === "mention") return mentionGroups({ query, docs, grants, connectors, canPick: nativePicker, t });
    return sign === "command" ? commandGroups({ query, plugins, kind, say, t }) : [];
    // `t` and `say` only change with the language, and no list is open then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sign, query, docs, grants, connectors, plugins, kind, nativePicker]);
  const options = groups.flatMap((group) => group.options);
  const active = options.find((option) => option.id === suggest.wanted)?.id ?? options[0]?.id ?? null;
  // « Manage plugins » always stands at the end of the commands.
  const nothing = sign === "mention" ? !options.length : sign === "command" && groups.length < 2;
  const empty = !nothing ? null : sign === "mention" ? t("noMention") : t(query ? "noCommand" : "noCommands");
  const found = options.length === 1 ? t("foundOne") : t("found", { n: options.length });

  const choose = ({ act }: Option) => {
    if (suggest.trigger) {
      const rest = withoutTrigger(readDraft(key).text, suggest.trigger);
      words.write(rest.text, rest.caret);
    }
    suggest.close();
    words.focus();
    switch (act.do) {
      case "attach": return add(act.attachment);
      case "pick": return void pick(act.kind);
      case "search": return setPicker(act.connectorId);
      case "connect": return go({ page: "connections", id: act.connectorId });
      case "plugins": return go({ page: "plugins" });
      case "command": return changeDraft(key, () => ({ command: { pluginId: act.pluginId, commandId: act.commandId } }));
    }
  };

  /** The buttons write the sign, so that what is typed next searches the list. */
  const onSign = (mark: "@" | "/") => {
    const area = words.field.current;
    if (!area || still) return;
    area.focus();
    const { text } = readDraft(key);
    const at = mark === "/" ? 0 : area.selectionEnd;
    const before = text.slice(0, at);
    const after = text.slice(at);
    const lead = before && !/\s$/.test(before) ? " " : "";
    const start = at + lead.length;
    words.write(`${before}${lead}${mark}${after && !/^\s/.test(after) ? " " : ""}${after}`, start + 1);
    // The sign must be drawn before its place can be measured.
    requestAnimationFrame(() => suggest.open({ kind: mark === "@" ? "mention" : "command", start, query: "" }));
  };

  /** True when the key was for the list. */
  const onKey = (event: KeyboardEvent): boolean => {
    if (!sign) return false;
    const chosen = options.find((option) => option.id === active);
    if (event.key === "ArrowDown") suggest.setWanted(step(options, active, 1));
    else if (event.key === "ArrowUp") suggest.setWanted(step(options, active, -1));
    else if (event.key === "Escape") suggest.close(true);
    else if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey && chosen) choose(chosen);
    else return false;
    return true;
  };

  return {
    open: sign !== null, label: t(sign === "command" ? "listCommand" : "listMention"), said: sign ? (empty ?? found) : "",
    anchor: suggest.anchor, groups, active, empty,
    setActive: suggest.setWanted, close: suggest.close, follow: suggest.follow, choose, onSign, onKey,
    picker,
    closePicker: () => {
      setPicker(null);
      words.focus();
    },
  };
}
