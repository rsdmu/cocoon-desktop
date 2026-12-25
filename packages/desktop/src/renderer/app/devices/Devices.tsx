import { useState } from "react";
import type { SessionSummary } from "@cocoon/shared";
import { Button, Icon, IconButton, List, Row, State } from "@cocoon/kit";
import { useDevices, useMe, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { devicesWords } from "../../i18n/devices.js";
import { shellWords } from "../../i18n/shell.js";
import { go } from "../areas.js";
import { nameOf } from "../names.js";
import { docOf } from "./format.js";
import { Allowed, Waiting } from "./DeviceList.js";
import { PairDialog } from "./PairDialog.js";
import { canManage } from "./requests.js";
import { WordRow } from "./WordRow.js";
import "./Devices.css";

export { PairDialog } from "./PairDialog.js";
export { DeviceRequests } from "./DeviceRequests.js";

const NONE: SessionSummary[] = [];

/** Where Cocoon can be used besides this window: who asks, Word, a phone, and who has access. */
export function DevicesPage() {
  const t = useT(devicesWords);
  const shell = useT(shellWords);
  const me = useMe();
  // The pane of Word is told by the row of Word.
  const others = useDevices().filter((one) => one.id !== me?.deviceId && one.kind !== "word" && (one.status === "connected" || one.status === "offline"));
  if (me && !canManage(me)) {
    return (
      <div className="dv-page">
        <State kind="empty" scene="none" title={t("closedTitle")} acts={<Button onPress={() => go({ page: "home" })}>{t("backToWork")}</Button>} />
      </div>
    );
  }
  return (
    <div className="dv-page">
      <header className="dv-top">
        <IconButton icon="back" label={shell("settings")} onPress={() => go({ page: "settings" })} />
        <h1>{t("title")}</h1>
      </header>
      <Waiting />
      <List label={t("title")} lined>
        <WordRow />
        <PhoneRow />
      </List>
      {others.length > 0 && <Allowed devices={others} />}
    </div>
  );
}

/** A phone opens one conversation: the latest. Another one is given from its own menu. */
function PhoneRow() {
  const t = useT(devicesWords);
  const sessions = useStore((s) => s.app?.sessions ?? NONE);
  const [pairs, setPairs] = useState(false);
  const latest = sessions.reduce<SessionSummary | undefined>((best, one) => (best && best.updatedAt >= one.updatedAt ? best : one), undefined);
  // It is given the document in front, when there is one: the same name as in the question.
  const title = latest && (docOf(latest, latest.activeDocId)?.title || nameOf(latest, t("untitled")));
  return (
    <>
      <Row
        className="dv-row"
        start={<Icon name="phone" />}
        title={t("kindPhone")}
        line={title ? t("canOpen", { title }) : t("phonesNone")}
        end={latest ? <Button onPress={() => setPairs(true)}>{t("connect")}</Button> : <Button onPress={() => go({ page: "home" })}>{t("phonesStart")}</Button>}
      />
      {latest && <PairDialog open={pairs} onClose={() => setPairs(false)} sessionId={latest.id} />}
    </>
  );
}
