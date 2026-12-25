import type { Device } from "@cocoon/shared";
import { Button, Icon, IconButton, List, Notice, Row, toast } from "@cocoon/kit";
import { client, useDevices, useLocale, useMe, useStore } from "../../client/store.js";
import { useT, when } from "../../i18n/index.js";
import { devicesWords } from "../../i18n/devices.js";
import { nameOf } from "../names.js";
import { until } from "./format.js";
import { Code, Reach, kindIcon, question } from "./parts.js";
import { useDesk, waitingRequests } from "./requests.js";
import { useAct } from "./useAct.js";

/** Requests that were put off: the same question, inside the page. */
export function Waiting() {
  const me = useMe();
  const devices = useDevices();
  const { pairing, later } = useDesk();
  // One place at a time: while a dialog asks, the page does not.
  if (pairing > 0) return null;
  return waitingRequests(devices, me?.deviceId).filter((one) => later.has(one.id)).map((device) => <Request key={device.id} device={device} />);
}

function Request({ device }: { device: Device }) {
  const t = useT(devicesWords);
  const act = useAct();
  const decide = async (approved: boolean) => {
    const done = await act.run(approved ? "allow" : "refuse", () => client().decideDevice(device.id, approved));
    if (done) toast({ text: t(approved ? "allowed" : "refused", { name: device.name }), tone: approved ? "success" : "plain" });
  };
  return (
    <section className="dv-request" aria-label={device.name}>
      <div className="dv-request-head">
        <div>
          <h2>{t(question[device.kind])}</h2>
          <p className="dv-second">{device.name} · {t("askCompare")}</p>
        </div>
        <Code code={device.code} />
      </div>
      <Reach scope={device.asks ?? device.scope} />
      {act.wrong && <Notice tone="danger">{act.wrong}</Notice>}
      <div className="dv-acts">
        <Button busy={act.busy === "refuse"} onPress={() => void decide(false)}>{t("refuse")}</Button>
        <Button kind="solid" busy={act.busy === "allow"} onPress={() => void decide(true)}>{t("allow")}</Button>
      </div>
    </section>
  );
}

/** Who has access, and the way to take it back. */
export function Allowed({ devices }: { devices: Device[] }) {
  const t = useT(devicesWords);
  const sorted = [...devices].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  return (
    <section className="dv-allowed" aria-labelledby="dv-list">
      <h2 id="dv-list">{t("list")}</h2>
      <List label={t("list")} lined>{sorted.map((device) => <One key={device.id} device={device} />)}</List>
    </section>
  );
}

function One({ device }: { device: Device }) {
  const t = useT(devicesWords);
  const locale = useLocale();
  const act = useAct();
  const session = useStore((s) => s.app?.sessions.find((one) => one.id === (device.asks ?? device.scope).sessionId));
  const revoke = async () => {
    const done = await act.run("revoke", async () => {
      await client().revokeDevice(device.id);
      return true;
    });
    if (done) toast({ text: t("revoked", { name: device.name }) });
  };
  const facts = [
    !(device.asks ?? device.scope).sessionId ? t("canSeeAll") : session ? t("canSeeOne", { title: nameOf(session, t("untitled")) }) : t("goneSession"),
    device.status === "connected" ? t("on") : t("seen", { when: when(locale, device.lastSeenAt) }),
    ...(device.expiresAt ? [t("ends", { when: until(locale, device.expiresAt) })] : []),
  ];
  return (
    <Row
      className="dv-row"
      start={<Icon name={kindIcon[device.kind]} />}
      title={device.name}
      line={act.wrong ? <span className="dv-wrong" role="alert">{act.wrong}</span> : facts.join(" · ")}
      end={<IconButton icon="close" label={t("revokeOf", { name: device.name })} busy={act.busy !== null} onPress={() => void revoke()} />}
    />
  );
}
