import { useEffect, useMemo, useState } from "react";
import { Button, IconButton, Menu, toast } from "@cocoon/kit";
import { hear } from "../app/areas.js";
import { Chat } from "../app/chat/Chat.js";
import { toastError } from "../client/say.js";
import { useChanges, useLocale, useSelection, useSession, useStore } from "../client/store.js";
import { plural, useT } from "../i18n/index.js";
import { wordCounted, wordWords } from "../i18n/word.js";
import { ChangeDock, isAt, MadeDock, type Waiting } from "./Changes.js";
import type { Link } from "./link.js";
import { MAX_PARAGRAPHS } from "./readDoc.js";
import { useLinkState } from "./useLinkState.js";

/** Signed in: the conversation about this document, and above it the change that waits for a yes. */
export function Pane({ link }: { link: Link }) {
  const t = useT(wordWords);
  const locale = useLocale();
  const { sessionId, docId, sync, cut } = useLinkState(link);
  const online = useStore((s) => s.link);
  const sets = useChanges(docId);
  const session = useSession(sessionId);
  const here = useSelection()?.blockIds?.[0];
  const [shownId, setShownId] = useState<string | null>(null);
  const [madeId, setMadeId] = useState<string | null>(null);

  const waiting = useMemo<Waiting[]>(
    () => sets.flatMap((set) => set.changes.filter((change) => change.status === "pending").map((change) => ({ set, change }))),
    [sets],
  );
  const shown = waiting.find((one) => one.change.id === shownId) ?? waiting[0];
  const made = session?.docs.find((doc) => doc.id === madeId && doc.id !== docId);

  // The person chose another paragraph in Word: its change is the one shown.
  useEffect(() => {
    const one = here && waiting.find(({ change }) => isAt(change, here));
    if (one) setShownId(one.change.id);
    // Only when the place changes: the arrows keep their say after that.
  }, [here]);

  // « Review » or « Open » pressed under an answer.
  useEffect(
    () =>
      hear("reveal", ({ docId: asked, blockId }) => {
        if (asked !== link.state.get().docId) return setMadeId(asked);
        setMadeId(null);
        const one = blockId ? waiting.find(({ change }) => isAt(change, blockId)) : waiting[0];
        if (!one) return;
        setShownId(one.change.id);
        link.goTo(one.change).catch(() => undefined);
      }),
    [link, waiting],
  );

  const readAgain = () => {
    link.sync().then(() => toast({ text: t("readDone"), tone: "success" }), toastError);
  };
  const newConversation = () => {
    setMadeId(null);
    link.newConversation().catch(toastError);
  };

  return (
    <div className="wd-pane">
      <header className="wd-head">
        <h1>{session?.title || t("chat")}</h1>
        <Menu
          label={t("more")}
          side="bottom-end"
          trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("more")} expanded={expanded} onPress={onPress} />}
          items={[
            { id: "new", label: t("newConversation"), icon: "add", onPress: newConversation },
            { id: "read", label: t("readAgain"), icon: "retry", onPress: readAgain },
          ]}
        />
      </header>
      {online === "off" ? (
        <p className="wd-strip" role="status">{t("lost")}</p>
      ) : sync === "failed" ? (
        <div className="wd-strip" role="status"><span>{t("syncFailed")}</span><Button onPress={readAgain}>{t("tryAgain")}</Button></div>
      ) : cut ? (
        <p className="wd-strip" role="status">{t("cut", { n: new Intl.NumberFormat(locale === "fr" ? "fr-CA" : "en-CA").format(MAX_PARAGRAPHS) })}</p>
      ) : null}
      {/* Always there, so that a screen reader hears it when it fills. */}
      <p className="wd-read" role="status">{waiting.length > 0 && plural(locale, waiting.length, wordCounted.waiting[locale][0], wordCounted.waiting[locale][1])}</p>
      {made ? (
        <MadeDock key={made.id} link={link} doc={made} onClose={() => setMadeId(null)} />
      ) : shown ? (
        <ChangeDock link={link} waiting={waiting} shown={shown} onShow={setShownId} />
      ) : null}
      <div className="wd-chat">{sessionId && <Chat key={sessionId} sessionId={sessionId} place="word" />}</div>
    </div>
  );
}
