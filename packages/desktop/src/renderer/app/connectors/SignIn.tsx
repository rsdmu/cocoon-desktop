import { useEffect, useState } from "react";
import type { Connector } from "@cocoon/shared";
import { Button, Pixels } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { connectorWords } from "../../i18n/connectors.js";
import { hostOf, openPage } from "./state.js";
import type { ConnectorActs } from "./useConnector.js";

function useSecondsLeft(until: string | undefined): number {
  const left = () => (until ? Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000)) : Infinity);
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    setSeconds(left());
    const tick = setInterval(() => setSeconds(left()), 1000);
    return () => clearInterval(tick);
    // `left` only reads `until`.
  }, [until]);
  return seconds;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The code is the whole of it: seen from afar, copied by the act that opens its page. */
export function SignIn({ connector, acts }: { connector: Connector; acts: ConnectorActs }) {
  const t = useT(connectorWords);
  const signIn = connector.signIn;
  const seconds = useSecondsLeft(signIn?.expiresAt);
  const cancel = <Button kind="plain" busy={acts.busy === "cancel"} onPress={() => void acts.cancel()}>{t("cancel")}</Button>;

  if (!signIn) return <div className="cx-wait"><Pixels label={t("starting")} />{cancel}</div>;
  if (seconds === 0) {
    return (
      <>
        <p role="status">{t("lateTitle")}</p>
        <div className="ex-acts">
          <Button kind="solid" busy={acts.busy === "connect"} onPress={() => void acts.renew()}>{t(signIn.code ? "newCode" : "startAgain")}</Button>
          {cancel}
        </div>
      </>
    );
  }
  const { code, url } = signIn;
  const start = () => {
    // Refused or not, the code stays on the screen to be typed.
    if (code) void navigator.clipboard?.writeText(code).catch(() => undefined);
    openPage(url);
  };
  return (
    <>
      {code && (
        <div className="cx-code">
          {/* Read out letter by letter, seen as one code that can be selected. */}
          <span className="ex-heard">{t("codeName", { code: [...code].join(", ") })}</span>
          <span className="cx-letters" aria-hidden="true">{code}</span>
          <span className="ex-quiet">{t("pageAt", { host: hostOf(url) ?? "" })}</span>
        </div>
      )}
      <Button kind={code ? "solid" : "quiet"} icon="external" full onPress={start}>{t(code ? "copyAndOpen" : "openAgain")}</Button>
      <div className="cx-wait">
        <Pixels label={t("waiting")} />
        <span className="cx-clock">{clock(seconds)}</span>
        {cancel}
      </div>
    </>
  );
}
