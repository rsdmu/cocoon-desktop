import { useState } from "react";
import type { Connector, ConnectorId } from "@cocoon/shared";
import { Button, Pixels, Skeleton, State, toast } from "@cocoon/kit";
import { client, useConnectors, useMe, useStore } from "../../client/store.js";
import { useSay, useT } from "../../i18n/index.js";
import { connectorWords } from "../../i18n/connectors.js";
import { go } from "../areas.js";
import { Shelf, type Extension } from "../extensions/Shelf.js";
import "./Connectors.css";
import { ConnectorPanel } from "./ConnectorPanel.js";
import { Disconnect } from "./Disconnect.js";
import { actOf, lineOf, nameOf, troubleOf } from "./state.js";
import { PlaceAlone } from "../shell/Place.js";

const order: ConnectorId[] = ["google_workspace", "microsoft_365", "browser"];

const open = (id?: ConnectorId) => go({ page: "connections", id });

export function ConnectorsPage({ id }: { id?: string }) {
  const t = useT(connectorWords);
  const say = useSay();
  const ready = useStore((s) => s.app !== null);
  const me = useMe();
  const connectors = useConnectors();
  const [leaving, setLeaving] = useState<Connector | null>(null);
  const chosen = connectors.find((one) => one.id === id);

  if (!ready) return <PlaceAlone><Skeleton shape="row" lines={3} label={t("loading")} /></PlaceAlone>;
  if (me?.kind === "phone") return <State kind="empty" scene="plug" title={t("notHere")} />;
  if (connectors.length === 0) return <State kind="failed" scene="plug" title={t("none")} line={t("noneLine")} />;

  // Web pages have no account: one press is the whole of it. An account first shows what it would read.
  const failed = (error: unknown) => toast({ text: troubleOf(error, t, say), tone: "danger" });
  // The word on the row does what it says; its panel then shows how it goes.
  const need = (one: Connector) => {
    if (one.state !== "signing_in") void client().connect(one.id).catch(failed);
    open(one.id);
  };
  const turn = (one: Connector, on: boolean) => {
    if (one.id !== "browser") return on ? open(one.id) : setLeaving(one);
    void (on ? client().connect(one.id) : client().disconnect(one.id)).catch(failed);
  };
  const asExtension = (one: Connector): Extension => {
    const act = actOf[one.state];
    return {
      id: one.id,
      name: nameOf(one, t),
      line: one.account ?? t(lineOf[one.id]),
      on: one.state === "on",
      need: act && (
        <>
          {one.state === "signing_in" ? <Pixels /> : null}
          <Button onPress={() => need(one)}>{t(act)}</Button>
        </>
      ),
    };
  };
  const items = order.flatMap((one) => connectors.filter((connector) => connector.id === one)).map(asExtension);
  const of = (which: string) => connectors.find((one) => one.id === which)!;
  return (
    <Shelf title={t("title")} kind="connector" groups={[{ items }]} chosen={id} onOpen={(one) => open(one === id ? undefined : of(one).id)} onTurn={(one, on) => turn(of(one), on)}>
      {chosen && <ConnectorPanel key={chosen.id} connector={chosen} onClose={() => open()} onLeave={() => setLeaving(chosen)} />}
      {leaving && <Disconnect connector={leaving} onClose={() => setLeaving(null)} />}
    </Shelf>
  );
}
