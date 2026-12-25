import { useCallback, useEffect, useState, type Ref } from "react";
import { Button, Skeleton, State } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";
import { actions, useMe, useSession } from "../../client/store.js";
import type { ChatPlace } from "../areas.js";
import { Composer } from "./Composer.js";
import { Empty } from "./Empty.js";
import { Head } from "./Head.js";
import { Thread } from "./Thread.js";
import "./Chat.css";

interface ChatProps {
  sessionId: string;
  place: ChatPlace;
  /** Under a document: every request before is shown, not only the last answer. */
  earlier?: boolean;
  /** In Word: the document whose changes are decided beside the answer. */
  inSight?: string | null;
  /** Where the document puts what is to decide, beside what Cocoon says of it. */
  decisions?: Ref<HTMLDivElement>;
}

/** What is asked and answered: a page of its own, or the foot of the document. */
export function Chat({ sessionId, place, earlier = false, inSight = null, decisions }: ChatProps) {
  const t = useT(chatWords);
  const detail = useSession(sessionId);
  const me = useMe();
  const [failed, setFailed] = useState<string | null>(null);

  const open = useCallback(() => {
    setFailed(null);
    actions.openSession(sessionId).catch(() => setFailed(sessionId));
  }, [sessionId]);
  useEffect(open, [open]);

  if (!detail) {
    return (
      <div className="ch-chat" data-place={place}>
        {failed === sessionId ? (
          <div className="ch-whole">
            <State kind="failed" scene="none" title={t("openFailed")} line={t("openFailedLine")} acts={<Button onPress={open}>{t("tryAgain")}</Button>} />
          </div>
        ) : (
          <div className="ch-wait"><Skeleton lines={5} label={t("loading")} /></div>
        )}
      </div>
    );
  }
  return (
    <div className="ch-chat" data-place={place} data-earlier={earlier || undefined}>
      {place !== "foot" && <Head key={`head-${sessionId}`} detail={detail} place={place} />}
      <div className="ch-now">
        <Thread key={sessionId} detail={detail} all={place !== "foot" || earlier} inSight={place === "foot" ? detail.activeDocId : inSight} canEdit={me.scope.canEdit} empty={<Empty detail={detail} />} />
        <div ref={decisions} className="ch-decide" />
      </div>
      {me.scope.canEdit && <div className="ch-dock"><Composer sessionId={sessionId} place={place} onSent={noop} /></div>}
    </div>
  );
}

/** The thread goes to one's own words by itself. */
const noop = () => undefined;
