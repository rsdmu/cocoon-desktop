import type { ReactNode } from "react";
import type { ChatMessage, ErrorCode } from "@cocoon/shared";
import { Button, Notice } from "@cocoon/kit";
import { useSay, useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";
import { isWeak } from "../../client/assistant.js";
import { useMe, useModel } from "../../client/store.js";
import { go, tell } from "../areas.js";
import { ModelSetup } from "../home/ModelSetup.js";

type Key = keyof typeof chatWords.en;
const TITLES: Partial<Record<ErrorCode, Key>> = {
  model_failed: "failedModel",
  connector_off: "failedConnector",
  offline: "failedOffline",
  not_allowed: "failedAccess",
  too_large: "failedLarge",
  busy: "failedBusy",
};

/** The assistant is not on this computer yet: it is installed from here, in the words of home, and the request goes again. */
function NoAssistant({ onRetry }: { onRetry?: () => void }) {
  const t = useT(chatWords);
  const { status } = useModel();
  const ready = status?.ready;
  const phone = useMe().kind === "phone";
  if (!ready && !phone) return <ModelSetup />;
  if (!ready && status && isWeak(status)) return <Notice title={t("cannotRunThere")} />;
  const again = ready && onRetry ? <Button kind="solid" onPress={onRetry}>{t("tryAgain")}</Button> : undefined;
  return (
    <Notice title={t(ready ? "setUpDone" : "failedModelMissing")} acts={again}>
      {ready ? null : t("setUpOnComputer")}
    </Notice>
  );
}

/** The request in the message again, with the files that went with it, to be put otherwise. */
export const putBack = (request: ChatMessage | undefined) => {
  if (request) tell("compose", { text: request.text, attachments: request.attachments, focus: true });
};

/** Why an answer did not come, and the next act for that very reason. */
export function Failure({ error, request, onRetry }: { error: NonNullable<ChatMessage["error"]>; request: ChatMessage | undefined; onRetry?: () => void }) {
  const t = useT(chatWords);
  const say = useSay();
  const me = useMe();
  // A phone or the Word pane has the conversation only: the pages are on the computer.
  const hasPages = me.kind === "desktop" || me.kind === "browser";
  const { code } = error;
  if (code === "model_missing") return <NoAssistant onRetry={onRetry} />;

  const acts: ReactNode[] = [];
  if (code === "connector_off" && hasPages) acts.push(<Button key="go" kind="solid" onPress={() => go({ page: "connections" })}>{t("connections")}</Button>);
  if (code === "not_allowed" && hasPages) acts.push(<Button key="go" kind="solid" onPress={() => go({ page: "settings", section: "files" })}>{t("fileAccess")}</Button>);
  if (code === "too_large" || code === "bad_request" || code === "unsupported") {
    acts.push(<Button key="edit" kind="solid" onPress={() => putBack(request)}>{t("editRequest")}</Button>);
  } else if (onRetry) {
    acts.push(<Button key="again" kind={acts.length ? "plain" : "solid"} onPress={onRetry}>{t("tryAgain")}</Button>);
  }
  return (
    <Notice tone="warning" title={t(TITLES[code] ?? "failedOther")} acts={acts.length ? acts : undefined}>
      <p>{say(error.message)}{code === "offline" && ` ${t("failedOfflineLine")}`}</p>
    </Notice>
  );
}
