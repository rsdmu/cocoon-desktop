import { useEffect, useRef } from "react";
import type { Device } from "@cocoon/shared";
import { Button, Dialog, Notice, toast } from "@cocoon/kit";
import { client, useDevices, useMe } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { devicesWords } from "../../i18n/devices.js";
import { Code, Reach, question } from "./parts.js";
import { askLater, canManage, useDesk, waitingRequests } from "./requests.js";
import { useAct } from "./useAct.js";
import "./Devices.css";

/** It can open while the person types: a key already on its way must not answer for them. */
const ARMED_AFTER = 500;

/** Mounted once by the shell: « Allow this phone? », from anywhere, one request at a time. */
export function DeviceRequests() {
  const me = useMe();
  const devices = useDevices();
  const { pairing, later } = useDesk();
  if (!canManage(me) || pairing > 0) return null;
  const queue = waitingRequests(devices, me?.deviceId).filter((device) => !later.has(device.id));
  return queue[0] ? <Ask key={queue[0].id} device={queue[0]} more={queue.length - 1} /> : null;
}

function Ask({ device, more }: { device: Device; more: number }) {
  const t = useT(devicesWords);
  const act = useAct();
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = performance.now();
  }, []);

  const decide = async (approved: boolean) => {
    if (performance.now() - shownAt.current < ARMED_AFTER) return;
    const answer = await act.run(approved ? "allow" : "refuse", () => client().decideDevice(device.id, approved));
    if (!answer) return;
    // Out of the queue at once, without waiting for the event.
    askLater(device.id);
    toast({ text: t(approved ? "allowed" : "refused", { name: device.name }), tone: approved ? "success" : "plain" });
  };

  return (
    <Dialog
      open
      size="s"
      title={t(question[device.kind])}
      onClose={() => askLater(device.id)}
      data-testid="device-request"
      acts={
        <>
          <Button onPress={() => void decide(false)} busy={act.busy === "refuse"}>{t("refuse")}</Button>
          <Button kind="solid" onPress={() => void decide(true)} busy={act.busy === "allow"}>{t("allow")}</Button>
        </>
      }
    >
      {/* The focus waits on the question, not on an answer. */}
      <div className="dv-ask" tabIndex={-1} data-autofocus="">
        <p className="dv-strong">{device.name}</p>
        <Code code={device.code} />
        <p className="dv-second">{t("askCompare")}</p>
        <Reach scope={device.asks ?? device.scope} />
        {act.wrong && <Notice tone="danger">{act.wrong}</Notice>}
        {more > 0 && <p className="dv-caption" aria-live="polite">{t("askMore", { n: more })}</p>}
      </div>
    </Dialog>
  );
}
