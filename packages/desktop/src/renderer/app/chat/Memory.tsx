import { useState } from "react";
import type { ChatMessage } from "@cocoon/shared";
import { Button, Chip } from "@cocoon/kit";
import { client, useLocale, useMe } from "../../client/store.js";
import { toastError } from "../../client/say.js";
import { chatWords } from "../../i18n/chat.js";
import { dayOf, useT } from "../../i18n/index.js";
import { goToMemory } from "../areas.js";

const ended = (text: string): string => (/[.!?…]["”»]?$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);

/** One act at a time; the message that comes back tells the rest. */
function useAct(): [boolean, (act: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false);
  return [busy, (act) => {
    if (busy) return;
    setBusy(true);
    act().catch(toastError).finally(() => setBusy(false));
  }];
}

/** Kept, at the person's own request, in the memory or in the settings: the page to look for it is named. The way back stays. */
export function Remembered({ message, remembered }: { message: ChatMessage; remembered: NonNullable<ChatMessage["remembered"]> }) {
  const t = useT(chatWords);
  const mayUndo = useMe().kind !== "phone";
  const [busy, act] = useAct();
  return (
    <div className="ch-work">
      <p role="status">{remembered.undone ? t("notRemembered") : t(remembered.where === "writing" ? "rememberedWriting" : "remembered", { text: ended(remembered.text) })}</p>
      {!remembered.undone && mayUndo && <Button busy={busy} onPress={() => act(() => client().undoRemembered(message.id))}>{t("undo")}</Button>}
    </div>
  );
}

/** Said twice: it can be kept, or not. Asked once. */
export function Offer({ message, offer }: { message: ChatMessage; offer: NonNullable<ChatMessage["offer"]> }) {
  const t = useT(chatWords);
  const may = useMe().kind !== "phone";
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
