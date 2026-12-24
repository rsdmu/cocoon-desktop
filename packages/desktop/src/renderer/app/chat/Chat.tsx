import { useCallback, useEffect, useState } from "react";
import { Button, Skeleton, State, useOneSide } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";
import { actions, useMe, useSession } from "../../client/store.js";
import type { ChatPlace } from "../areas.js";
import { Composer } from "./Composer.js";
import { Empty } from "./Empty.js";
import { Head } from "./Head.js";
import { Thread } from "./Thread.js";
import "./Chat.css";

/** The inside of the conversation's panel: its head, the thread, the composer at the foot. */
export function Chat({ sessionId, place }: { sessionId: string; place: ChatPlace }) {
  const t = useT(chatWords);
  const detail = useSession(sessionId);
  const me = useMe();
  const narrow = useOneSide();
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
    <div className="ch-chat" data-place={place}>
      <Head key={`head-${sessionId}`} detail={detail} place={place} />
      <Thread key={sessionId} detail={detail} inSight={place === "beside" && !narrow ? detail.activeDocId : null} canEdit={me.scope.canEdit} empty={<Empty detail={detail} />} />
      {me.scope.canEdit && <div className="ch-dock"><Composer sessionId={sessionId} place={place} onSent={noop} /></div>}
    </div>
  );
}

/** The thread goes to one's own words by itself. */
const noop = () => undefined;
