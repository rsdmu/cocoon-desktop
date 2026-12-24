import type { Connector } from "@cocoon/shared";
import { Button, Dialog, Notice } from "@cocoon/kit";
import { useSay, useT } from "../../i18n/index.js";
import { connectorWords } from "../../i18n/connectors.js";
import { nameOf, troubleOf } from "./state.js";
import { useConnectorActs } from "./useConnector.js";

/** An account is forgotten only after a yes: to have it back is a new sign-in. */
export function Disconnect({ connector, onClose }: { connector: Connector; onClose: () => void }) {
  const t = useT(connectorWords);
  const say = useSay();
  const acts = useConnectorActs(connector.id);
  const leave = async () => {
    if (await acts.disconnect()) onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="s"
      title={t("disconnectAsk", { name: nameOf(connector, t) })}
      acts={<>
        <Button kind="plain" onPress={onClose}>{t("cancel")}</Button>
        <Button kind="danger" busy={acts.busy === "disconnect"} onPress={() => void leave()}>{t("disconnect")}</Button>
      </>}
    >
      <div className="ex-stack">
        {acts.error ? <Notice tone="danger">{troubleOf(acts.error, t, say).line}</Notice> : null}
        <p>{t("disconnectLine")}</p>
      </div>
    </Dialog>
  );
}
