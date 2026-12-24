import { useEffect, useState } from "react";
import type { Attachment, ConnectorId, ConnectorItem } from "@cocoon/shared";
import { Button, Choice, Dialog, Field, Search, Segment, State, Status } from "@cocoon/kit";
import { useConnectors, useLocale, useMe } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { useT } from "../../i18n/index.js";
import { connectorWords, countOf } from "../../i18n/connectors.js";
import { go } from "../areas.js";
import { ItemWords, Items, walkRows } from "./Items.js";
import { addressOf, nameOf } from "./state.js";
import { useFound } from "./useConnector.js";
import "../extensions/Extensions.css";
import "./Connectors.css";

interface ConnectorPickerProps {
  connectorId: ConnectorId;
  /** Called once for each thing chosen, then `onClose`. */
  onPick: (attachment: Attachment) => void;
  onClose: () => void;
}

const asAttachment = (item: ConnectorItem): Attachment => ({ kind: "connector", connectorId: item.connectorId, name: item.title, itemId: item.id });

/** Attach a mail, a file, an event or a page to the message being written. */
export function ConnectorPicker({ connectorId, onPick, onClose }: ConnectorPickerProps) {
  const t = useT(connectorWords);
  const locale = useLocale();
  const connector = useConnectors().find((one) => one.id === connectorId);
  const [chosen, setChosen] = useState<ConnectorItem[]>([]);
  const web = connectorId === "browser";
  const on = connector?.state === "on";
  const attach = () => {
    if (chosen.length === 0) return;
    chosen.forEach((item) => onPick(asAttachment(item)));
    onClose();
  };
  const name = connector ? nameOf(connector, t) : "";

  return (
    <Dialog
      open
      onClose={onClose}
      size="m"
      title={web ? t("pickPage") : t("pickTitle", { name })}
      data-testid="connector-picker"
      acts={on ? <>
        <span className="cx-chosen" role="status">{!web && chosen.length > 0 ? countOf("chosen", locale, chosen.length) : ""}</span>
        <Button kind="plain" onPress={onClose}>{t("cancel")}</Button>
        <Button kind="solid" why={chosen.length ? undefined : t(web ? "checkFirst" : "chooseFirst")} onPress={attach}>
          {chosen.length > 1 ? t("attachMany", { n: chosen.length }) : t("attach")}
        </Button>
      </> : <Button kind="plain" onPress={onClose}>{t("cancel")}</Button>}
    >
      {!on ? <NotOn connectorId={connectorId} onClose={onClose} />
        : web ? <PagePicker connectorId={connectorId} onChosen={setChosen} onAttach={attach} chosen={chosen} onClose={onClose} />
        : <ItemPicker connectorId={connectorId} name={name} chosen={chosen} onChosen={setChosen} onClose={onClose} />}
    </Dialog>
  );
}

/** The way back when the account is off, waits for a setup, or its sign-in has ended. */
function NotOn({ connectorId, onClose }: { connectorId: ConnectorId; onClose: () => void }) {
  const t = useT(connectorWords);
  const connector = useConnectors().find((one) => one.id === connectorId);
  const me = useMe();
  const ended = connector?.state === "expired";
  const elsewhere = me?.kind === "word" || me?.kind === "phone";
  const line = t(ended ? "expiredLine" : "isOffLine");
  return (
    <State
      kind="empty"
      scene="plug"
      title={ended ? t("expiredTitle") : t("isOff", { name: connector ? nameOf(connector, t) : t("title") })}
      line={elsewhere ? t("onComputer") : line}
      acts={elsewhere ? undefined : (
        <Button kind="solid" onPress={() => { onClose(); go({ page: "connections", id: connectorId }); }}>
          {t(ended ? "signInAgain" : "goConnections")}
        </Button>
      )}
    />
  );
}

const lost = (error: unknown) => error instanceof ClientError && error.code === "connector_off";

interface PickProps { connectorId: ConnectorId; chosen: ConnectorItem[]; onChosen: (items: ConnectorItem[]) => void; onClose: () => void }

function ItemPicker({ connectorId, name, chosen, onChosen, onClose }: PickProps & { name: string }) {
  const t = useT(connectorWords);
  const locale = useLocale();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const { found, again } = useFound(connectorId, query.trim(), kind === "all" ? undefined : kind);
  if (found.phase === "failed" && lost(found.error)) return <NotOn connectorId={connectorId} onClose={onClose} />;

  const toggle = (item: ConnectorItem, add: boolean) =>
    onChosen(add ? [...chosen, item] : chosen.filter((one) => one.id !== item.id));
  const nothingYet = found.phase === "done" && found.items.length === 0 && !query.trim();
  return (
    <div className="cx-picker" onKeyDown={walkRows}>
      <Search autoFocus label={t("tryLabel", { name })} placeholder={t("searchHint")} value={query} onChange={setQuery} found={found.phase === "done" ? countOf("found", locale, found.items.length) : undefined} />
      <Segment
        full
        label={t("kinds")}
        value={kind}
        onChange={setKind}
        items={[{ id: "all", label: t("all") }, { id: "email", label: t("email") }, { id: "file", label: t("file") }, { id: "event", label: t("event") }]}
      />
      <div className="cx-results">
        {nothingYet ? (
          <div className="cx-none"><p>{t("nothingYet")}</p><p className="ex-quiet">{t("nothingYetLine")}</p></div>
        ) : (
          <Items found={found} again={again}>
            {(items) => (
              <ul className="cx-rows" aria-label={t("results")}>
                {items.map((item) => (
                  <li key={item.id}>
                    <Choice as="check" label={<ItemWords item={item} />} checked={chosen.some((one) => one.id === item.id)} onChange={(add) => toggle(item, add)} />
                  </li>
                ))}
              </ul>
            )}
          </Items>
        )}
      </div>
    </div>
  );
}

function PagePicker({ connectorId, chosen, onChosen, onAttach, onClose }: PickProps & { onAttach: () => void }) {
  const t = useT(connectorWords);
  const [typed, setTyped] = useState("");
  const [address, setAddress] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const { found, again } = useFound(connectorId, address, "page", 0);
  const page = found.phase === "done" ? found.items[0] : undefined;
  // There is one page to attach: nothing more to tick.
  useEffect(() => {
    if (page) onChosen([page]);
    // `onChosen` is the setter of the dialog.
  }, [page]);
  if (found.phase === "failed" && lost(found.error)) return <NotOn connectorId={connectorId} onClose={onClose} />;

  const ready = page !== undefined && chosen[0]?.id === page.id;
  const check = () => {
    if (ready) return onAttach();
    const whole = addressOf(typed);
    setWrong(!whole);
    if (whole && whole === address) again();
    setAddress(whole);
  };
  return (
    <div className="cx-picker">
      <div className="cx-address">
        <Field label={t("address")} type="url" autoComplete="off" autoFocus value={typed} hint={t("addressHint")} wrong={wrong ? t("addressWrong") : undefined} onEnter={check} onChange={(value) => { setTyped(value); setWrong(false); setAddress(null); onChosen([]); }} />
        <Button busy={found.phase === "searching" || found.phase === "slow"} onPress={check}>{t("check")}</Button>
      </div>
      <Items found={found} page again={again}>
        {(items) => <div className="cx-page-found"><Status tone="success" label={t("pageReady")} /><ItemWords item={items[0]} /></div>}
      </Items>
    </div>
  );
}
