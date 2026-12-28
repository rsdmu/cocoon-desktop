import { useMemo, useState } from "react";
import type { DocSummary, Selection } from "@cocoon/shared";
import { isWeak } from "../../../client/assistant.js";
import { useConnectors, useLink, useMe, usePlugins, useSelection, useSession, useSettings, useStore } from "../../../client/store.js";
import type { Draft } from "./drafts.js";

const NO_DOCS: DocSummary[] = [];

const signOf = (selection: Selection): string =>
  [selection.docId, selection.blockIds?.join(), selection.range?.sheetId, selection.range?.a1, selection.slideId, selection.text].join("|");

/** What the composer reads around it: the conversation, the work, what is on, and what is selected. */
export function useAround(sessionId: string | null, draft: Draft) {
  const session = useSession(sessionId);
  const plugins = usePlugins();
  const connectors = useConnectors();
  const me = useMe();
  const linkState = useLink();
  const sendKeys = useSettings().shortcuts.send ?? "Enter";
  const app = useStore((s) => s.app);
  const selected = useSelection();
  const [putAway, setPutAway] = useState<string | null>(null);

  const docs = session?.docs ?? NO_DOCS;
  // A selection left by another conversation is not about this one.
  const about = selected && docs.some((doc) => doc.id === selected.docId) && signOf(selected) !== putAway
    && (selected.text.trim() || selected.range || selected.slideId);
  // Settings, connections and plugins are pages of the computer: not on a phone, not in Word.
  const pages = me.kind === "desktop" || me.kind === "browser";
  const phone = me.kind === "phone";
  /** What « @ » may offer here: a phone gives only the document it was given. */
  const offers = useMemo(() => ({
    docs: phone ? docs.filter((doc) => doc.id === me.scope.docId) : docs,
    connectors: phone ? [] : pages ? connectors : connectors.filter((one) => one.state === "on"),
  }), [docs, connectors, phone, pages, me.scope.docId]);
  const command = useMemo(() => {
    const plugin = plugins.find((one) => one.id === draft.command?.pluginId && one.enabled);
    return plugin?.manifest.commands?.find((one) => one.id === draft.command?.commandId) ?? null;
  }, [plugins, draft.command]);

  return {
    docs, plugins, offers, pages, command, sendKeys,
    grants: app?.grants,
    nativePicker: Boolean(app?.host.nativePicker) && me.kind === "desktop",
    modelReady: app?.model.ready ?? true,
    weak: app ? isWeak(app.model) : false,
    otherChip: app?.model.otherChip,
    /** Before the first answer of the gateway, nothing is lost yet. */
    linked: linkState === "on" || !app,
    kind: docs.find((doc) => doc.id === session?.activeDocId)?.kind ?? ("none" as const),
    noMemory: session?.memory === false,
    answer: session?.messages.find((message) => message.role === "assistant" && message.status === "streaming"),
    selection: about ? selected : null,
    dropSelection: () => setPutAway(selected && signOf(selected)),
  };
}

export type Around = ReturnType<typeof useAround>;
