import { useState } from "react";
import type { ChatMessage } from "@cocoon/shared";
import { Button, Chip } from "@cocoon/kit";
import { client, useLocale, useMe, useStore } from "../../client/store.js";
import { toastError } from "../../client/say.js";
import { chatWords } from "../../i18n/chat.js";
import { dayOf, useT } from "../../i18n/index.js";
import { goToMemory } from "../areas.js";

const ended = (text: string): string => (/[.!?…]["”»]?$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** From a phone: when it may change things and the person left the memory on for phones. */
function useMayChange(): boolean {
  const { kind, scope } = useMe();
  const onPhone = useStore((s) => Boolean(s.app?.settings.useMemory && s.app.settings.memoryOnPhone));
  return kind !== "phone" || (scope.canEdit && scope.memory === true && onPhone);
}

/** One act at a time; the message that comes back tells the rest. */
function useAct(): [boolean, (act: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false);
  return [busy, (act) => {
    if (busy) return;
    setBusy(true);
    act().catch(toastError).finally(() => setBusy(false));
  }];
}

/** Kept or deleted at the person's own request, with the way back. What went into the settings names its page. */
export function Remembered({ message }: { message: ChatMessage }) {
  const t = useT(chatWords);
  const mayUndo = useMayChange();
  const [busy, act] = useAct();
  const { remembered, forgotten } = message;
  const told = remembered ?? forgotten;
  if (!told) return null;
  const said = !remembered ? "forgotten" : remembered.where === "writing" ? "rememberedWriting" : "remembered";
  return (
    <div className="ch-work">
      <p role="status">{told.undone ? t(remembered ? "notRemembered" : "notForgotten") : t(said, { text: ended(told.text) })}</p>
      {!told.undone && mayUndo && <Button busy={busy} onPress={() => act(() => client().undoRemembered(message.id))}>{t("undo")}</Button>}
    </div>
  );
}

/** Said twice: it can be kept, or not. Asked once. */
export function Offer({ message, offer }: { message: ChatMessage; offer: NonNullable<ChatMessage["offer"]> }) {
  const t = useT(chatWords);
  const may = useMayChange();
  const [busy, act] = useAct();
  if (offer.answer || !may) return null;
  return (
    <div className="ch-work" role="group" aria-label={offer.text}>
      <p>{offer.text}</p>
      <Button kind="solid" busy={busy} onPress={() => act(() => client().answerOffer(message.id, "yes"))}>{t("remember")}</Button>
      <Button kind="plain" onPress={() => act(() => client().answerOffer(message.id, "no"))}>{t("no")}</Button>
    </div>
  );
}

/** The facts of the memory that stand in the answer, as a source is named: by their day. */
export function UsedMemory({ used }: { used: NonNullable<ChatMessage["used"]> }) {
  const t = useT(chatWords);
  const locale = useLocale();
  const { kind } = useMe();
  // The page of the memory is on the computer: not on a phone, not in Word.
  const pages = kind === "desktop" || kind === "browser";
  const byDay = new Map<string, string[]>();
  for (const { id, createdAt } of used) {
    const day = dayOf(locale, createdAt);
    byDay.set(day, [...(byDay.get(day) ?? []), id]);
  }
  return (
    <ul className="ch-tags" aria-label={t("fromMemory")}>
      {[...byDay].map(([day, ids]) => <li key={day}><Chip label={t("memoryOf", { day })} onPress={pages ? () => goToMemory(ids) : undefined} /></li>)}
    </ul>
  );
}
