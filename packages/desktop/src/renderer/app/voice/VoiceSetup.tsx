import { useState } from "react";
import { Button, Progress } from "@cocoon/kit";
import { toastError } from "../../client/say.js";
import { client, useLocale, useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { useT } from "../../i18n/index.js";
import { voiceWords } from "../../i18n/voice.js";
import { failedWords, gigabytes, isAtWork, phaseWords } from "../home/ModelSetup.js";
import "./Voice.css";

/** The first time one speaks: what is needed, its size, and the download when the person asks. */
export function VoiceSetup({ onClose }: { onClose: () => void }) {
  const t = useT(voiceWords);
  const home = useT(homeWords);
  const locale = useLocale();
  const voice = useStore((s) => s.app?.voice);
  const progress = useStore((s) => s.voiceProgress);
  const [asked, setAsked] = useState(false);
  if (!voice || voice.state === "ready") return null;
  const run = (act: () => Promise<unknown>) => {
    setAsked(true);
    act().catch(toastError).finally(() => setAsked(false));
  };

  if (progress && isAtWork(progress)) {
    const known = progress.phase === "downloading" && progress.totalBytes > 0;
    return (
      <div className="vo-setup" data-testid="voice-progress">
        <Progress
          label={phaseWords(home, progress)}
          value={known ? progress.bytesDownloaded / progress.totalBytes : null}
          line={known ? home("modelAmount", { done: gigabytes(locale, progress.bytesDownloaded), total: gigabytes(locale, progress.totalBytes) }) : undefined}
        />
        <Button kind="plain" busy={asked} onPress={() => run(() => client().cancelVoice())}>{home("modelCancel")}</Button>
      </div>
    );
  }
  const failed = progress?.phase === "error" ? progress : null;
  return (
    <div className="vo-setup" data-testid="voice-missing" role={failed ? "alert" : "status"}>
      <p>{failed ? home("modelFailed") : t("first")}</p>
      <p className="vo-setup-size">{failed ? failedWords(home, failed) : t("size", { size: gigabytes(locale, Math.max(0, voice.bytes - voice.keptBytes)) })}</p>
      <Button kind="solid" busy={asked} onPress={() => run(() => client().prepareVoice())}>{failed ? home("retry") : t("get")}</Button>
      <Button kind="plain" onPress={onClose}>{t("notNow")}</Button>
    </div>
  );
}
