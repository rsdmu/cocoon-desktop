import { useState } from "react";
import { Button, Dialog, Icon, IconButton, Menu, Notice, Row, toast } from "@cocoon/kit";
import { client, useDevices } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { devicesWords } from "../../i18n/devices.js";
import { useAct } from "./useAct.js";
import { placeOf, useWord, type WordPlace } from "./useWord.js";

const LINE = {
  unsupported: "wordUnsupported", missing: "wordMissing", off: "wordOff", untrusted: "wordUntrusted", ready: "wordReady", on: "on",
} as const satisfies Record<WordPlace, string>;

/** Word: where it stands, and the one next act. */
export function WordRow() {
  const t = useT(devicesWords);
  const { status, wrong, look, put } = useWord();
  const panes = useDevices().filter((one) => one.kind === "word" && (one.status === "connected" || one.status === "offline"));
  const act = useAct();
  const [asks, setAsks] = useState<"install" | "remove" | null>(null);
  const place = status && placeOf(status);

  const close = () => {
    act.clear();
    setAsks(null);
  };
  const install = async () => {
    const next = await act.run("install", () => client().installWord(true));
    if (!next) return;
    put(next);
    // A « no » to the system's question leaves the dialog where it is, with its reason.
    if (placeOf(next) !== "untrusted") close();
  };
  const remove = async () => {
    const next = await act.run("remove", async () => {
      for (const pane of panes) await client().revokeDevice(pane.id);
      return client().removeWord();
    });
    if (!next) return;
    put(next);
    close();
    toast({ text: t("wordRemoved") });
  };

  return (
    <>
      <Row
        className="dv-row"
        start={<Icon name="word" />}
        title={t("word")}
        line={<span role="status">{wrong ?? (place ? t(LINE[place]) : t("wordWaiting"))}</span>}
        end={
          <>
            {wrong || place === "missing" ? <Button onPress={() => void look()}>{t("tryAgain")}</Button> : null}
            {!wrong && (place === "off" || place === "untrusted") ? <Button onPress={() => setAsks("install")}>{t("install")}</Button> : null}
            {status?.addinInstalled ? (
              <Menu
                label={t("word")}
                side="bottom-end"
                trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("more")} expanded={expanded} onPress={onPress} />}
                items={[{ id: "remove", label: t("wordRemove"), icon: "delete", danger: true, onPress: () => setAsks("remove") }]}
              />
            ) : null}
          </>
        }
      />
      <Dialog
        open={asks !== null}
        size="s"
        title={t(asks === "remove" ? "wordRemoveTitle" : "wordInstallTitle")}
        onClose={close}
        acts={
          <>
            <Button kind="plain" onPress={close}>{t("cancel")}</Button>
            {asks === "remove" ? (
              <Button kind="danger" busy={act.busy !== null} onPress={() => void remove()}>{t("wordRemove")}</Button>
            ) : (
              <Button kind="solid" busy={act.busy !== null} onPress={() => void install()}>{t("install")}</Button>
            )}
          </>
        }
      >
        <div className="dv-ask">
          <p>{t(asks === "remove" ? "wordRemoveLine" : "wordInstallLine")}</p>
          {act.wrong && <Notice tone="danger">{act.wrong}</Notice>}
          {asks === "install" && !act.wrong && !act.busy && place === "untrusted" && <Notice tone="warning">{t("wordUntrusted")}</Notice>}
        </div>
      </Dialog>
    </>
  );
}
