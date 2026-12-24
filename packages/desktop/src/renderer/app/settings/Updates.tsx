import { useState } from "react";
import type { UpdateStatus } from "@cocoon/shared";
import { Button, Choice, FileDrop, Notice, toast } from "@cocoon/kit";
import { client, useLocale } from "../../client/store.js";
import { useSay, useT, when } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { size } from "./format.js";
import { SITE } from "./links.js";
import { useLoaded } from "./loading.js";
import { Line } from "./Section.js";
import { useAttempt } from "./saving.js";

/** Off, nothing changes the version. On, the person gives the file of an update. */
export function Updates({ allowed, busy, onAllow }: { allowed: boolean; busy: boolean; onAllow: (allowed: boolean) => void }) {
  const t = useT(settingsWords);
  const [loaded, { again, put }] = useLoaded(() => client().updates());
  return (
    <>
      <Choice as="switch" className="st-switch" label={t("optIn")} hint={t("optInLine")} checked={allowed} busy={busy} onChange={onAllow} />
      {loaded.state === "failed" ? <Line name={t("updatesFailed")}><Button onPress={again}>{t("retry")}</Button></Line> : null}
      {allowed && loaded.state === "ready" ? <CheckFile status={loaded.value} onStatus={put} /> : null}
      {loaded.state === "ready" && loaded.value.canRollback ? <Back status={loaded.value} onStatus={put} /> : null}
    </>
  );
}

function CheckFile({ status, onStatus }: { status: UpdateStatus; onStatus: (status: UpdateStatus) => void }) {
  const t = useT(settingsWords);
  const say = useSay();
  const locale = useLocale();
  const attempt = useAttempt();
  const [busy, setBusy] = useState(false);
  const { available, lastCheckedAt } = status;

  const check = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const next = await attempt(async () => client().checkUpdate((await client().upload(file)).uploadId));
    setBusy(false);
    if (next) onStatus(next);
  };

  return (
    <div className="st-check">
      <FileDrop label={t("checkFile")} hint={t("checkHint")} accept=".json" busy={busy} onFiles={(files) => void check(files[0])} />
      <div role="status">
        {available ? (
          <Notice tone="info" title={t("available", { version: available.version })} acts={<Button href={`${SITE}/releases`} icon="external">{t("getIt")}</Button>}>
            <p>{say(available.notes)}</p>
            <p>{size(locale, available.sizeBytes)}</p>
          </Notice>
        ) : lastCheckedAt ? (
          <p className="st-second">{`${t("upToDate")}. ${t("lastChecked", { when: when(locale, lastCheckedAt) })}`}</p>
        ) : null}
      </div>
    </div>
  );
}

function Back({ status, onStatus }: { status: UpdateStatus; onStatus: (status: UpdateStatus) => void }) {
  const t = useT(settingsWords);
  const attempt = useAttempt();
  const [busy, setBusy] = useState(false);

  const back = async () => {
    setBusy(true);
    const next = await attempt(() => client().rollbackUpdate());
    setBusy(false);
    if (!next) return;
    onStatus(next);
    toast({ text: t("updateBackDone"), tone: "success", stay: true });
  };

  return (
    <Line name={status.previousVersion ? t("updateBack", { version: status.previousVersion }) : t("previous")} line={t("updateBackLine")}>
      <Button busy={busy} hold={{ how: t("holdBack"), again: t("holdBackAgain") }} onPress={() => void back()}>{t("goBack")}</Button>
    </Line>
  );
}
