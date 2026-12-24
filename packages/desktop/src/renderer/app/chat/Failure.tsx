import { useState, type ReactNode } from "react";
import type { ChatMessage, ErrorCode } from "@cocoon/shared";
import { Button, Notice, Progress } from "@cocoon/kit";
import { useSay, useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";
import { client, useLocale, useMe, useModel } from "../../client/store.js";
import { toastError } from "../../client/say.js";
import { go, tell } from "../areas.js";

type Key = keyof typeof chatWords.en;
const TITLES: Partial<Record<ErrorCode, Key>> = {
  model_missing: "failedModelMissing",
  model_failed: "failedModel",
  connector_off: "failedConnector",
  offline: "failedOffline",
  not_allowed: "failedAccess",
  too_large: "failedLarge",
  busy: "failedBusy",
};

/** The assistant is not on this computer yet: it is set up from here, and the request goes again. */
function SetUp({ onRetry }: { onRetry?: () => void }) {
  const t = useT(chatWords);
  const locale = useLocale();
  const { status, progress } = useModel();
  const me = useMe();
  const [asked, setAsked] = useState(false);

  if (status?.ready) {
    return onRetry ? <Button onPress={onRetry}>{t("tryAgain")}</Button> : null;
  }
  if (me.kind === "phone") return <p>{t("setUpOnComputer")}</p>;
  const ended = progress && ["error", "cancelled", "done"].includes(progress.phase);
  if (progress ? !ended : asked) {
    const line = progress ? (locale === "fr" ? progress.messageFr : progress.messageEn) : undefined;
    const known = progress?.phase === "downloading" && progress.totalBytes > 0;
    return <Progress label={t("settingUp")} value={known ? progress.percent / 100 : null} line={line} />;
  }
  const start = () => {
    setAsked(true);
    client().prepareModel().catch((error: unknown) => {
      setAsked(false);
      toastError(error);
    });
  };
  return (
    <div className="ch-setup">
      {progress?.phase === "error" && <p>{locale === "fr" ? progress.messageFr : progress.messageEn}</p>}
      <Button onPress={start}>{t("setUp")}</Button>
    </div>
  );
}

/** Why an answer did not come, and the next act for that very reason. */
export function Failure({ error, request, onRetry }: { error: NonNullable<ChatMessage["error"]>; request: string; onRetry?: () => void }) {
  const t = useT(chatWords);
  const say = useSay();
  const me = useMe();
  // A phone or the Word pane has the conversation only: the pages are on the computer.
  const hasPages = me.kind === "desktop" || me.kind === "browser";
  const { code } = error;
  const ready = useModel().status?.ready;
  const title = code === "model_missing" && ready ? "setUpDone" : (TITLES[code] ?? "failedOther");

  const acts: ReactNode[] = [];
  if (code === "connector_off" && hasPages) acts.push(<Button key="go" onPress={() => go({ page: "connections" })}>{t("connections")}</Button>);
  if (code === "not_allowed" && hasPages) acts.push(<Button key="go" onPress={() => go({ page: "settings", section: "files" })}>{t("fileAccess")}</Button>);
  if (code === "too_large" || code === "bad_request" || code === "unsupported") {
    acts.push(<Button key="edit" onPress={() => tell("compose", { text: request, focus: true })}>{t("editRequest")}</Button>);
  } else if (onRetry && code !== "model_missing") {
    acts.push(<Button key="again" kind={acts.length ? "plain" : "quiet"} icon="retry" onPress={onRetry}>{t("tryAgain")}</Button>);
  }
  return (
    <Notice tone={code === "model_missing" ? "plain" : "warning"} title={t(title)} acts={acts.length ? acts : undefined}>
      {code === "model_missing" ? <SetUp onRetry={onRetry} /> : <p>{say(error.message)}{code === "offline" && ` ${t("failedOfflineLine")}`}</p>}
    </Notice>
  );
}
