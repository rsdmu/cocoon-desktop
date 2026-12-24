import { useEffect, useRef, useState } from "react";
import type { Bilingual, Connector } from "@cocoon/shared";
import { Button, Choice, Notice, Panel, useNarrow } from "@cocoon/kit";
import { useLocale } from "../../client/store.js";
import { useSay, useT, when } from "../../i18n/index.js";
import { connectorWords, type ConnectorKey } from "../../i18n/connectors.js";
import { Abilities, Facts, Hosts, type Fact } from "../extensions/May.js";
import { Setup } from "./Setup.js";
import { SignIn } from "./SignIn.js";
import { nameOf, troubleOf, type Words } from "./state.js";
import { useConnectorActs, type ConnectorActs } from "./useConnector.js";

interface PanelProps { connector: Connector; onClose: () => void; /** Asks, then forgets the account. */ onLeave: () => void }

/** One connection. Its content follows the state, and the focus follows the content. */
export function ConnectorPanel({ connector, onClose, onLeave }: PanelProps) {
  const t = useT(connectorWords);
  const say = useSay();
  const narrow = useNarrow();
  const acts = useConnectorActs(connector.id);
  const [setup, setSetup] = useState(false);
  const stage = setup && connector.state !== "signing_in" && connector.state !== "on" ? "needs_setup" : connector.state;
  const title = t(titleOf(connector, stage));

  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const shown = useRef(stage);
  const [heard, setHeard] = useState("");
  useEffect(() => {
    if (shown.current === stage) return;
    shown.current = stage;
    // The control that was pressed left with the old content. A person who is elsewhere keeps their place, and hears it.
    const at = document.activeElement;
    if (!at || at === document.body || body.current?.contains(at)) heading.current?.focus();
    else setHeard(title);
  }, [stage, title]);

  const trouble = acts.error ? troubleOf(acts.error, t, say) : null;
  return (
    <Panel open onClose={onClose} title={nameOf(connector, t)} mode={narrow ? "over" : "docked"}>
      <div className="ex-stack" ref={body}>
        {/* What the content shows by itself is only read out. */}
        <h3 className={plain.has(stage) || connector.signIn?.code ? "ex-heard" : "ex-title"} ref={heading} tabIndex={-1}>{title}</h3>
        <p className="ex-heard" role="status">{heard}</p>
        {trouble && <Notice tone="danger" title={trouble.title} onClose={acts.clearError}>{trouble.line}</Notice>}
        <Stage connector={connector} stage={stage} acts={acts} onLeave={onLeave} onSetup={setSetup} />
      </div>
    </Panel>
  );
}

const plain = new Set<Connector["state"]>(["off", "on"]);

function titleOf(connector: Connector, stage: Connector["state"]): ConnectorKey {
  switch (stage) {
    case "off": return "offTitle";
    case "needs_setup": return "setupTitle";
    case "signing_in": return connector.signIn?.code ? "codeTitle" : "browserTitle";
    case "on": return "onTitle";
    case "expired": return "expiredTitle";
    case "failed": return "failedTitle";
  }
}

interface StageProps { connector: Connector; stage: Connector["state"]; acts: ConnectorActs; onLeave: () => void; onSetup: (open: boolean) => void }

function Stage({ connector, stage, acts, onLeave, onSetup }: StageProps) {
  const t = useT(connectorWords);
  const say = useSay();
  const change = connector.setup?.length ? <Button kind="plain" onPress={() => onSetup(true)}>{t("setupChange")}</Button> : null;
  const connect = (label: ConnectorKey) => <Button kind="solid" busy={acts.busy === "connect"} onPress={() => void acts.connect()}>{t(label)}</Button>;

  switch (stage) {
    case "signing_in":
      return <SignIn connector={connector} acts={acts} />;
    case "on":
      return <On connector={connector} acts={acts} onLeave={onLeave} />;
    case "needs_setup":
      return <Setup connector={connector} acts={acts} onSaved={() => onSetup(false)} onCancel={connector.state === "needs_setup" ? undefined : () => onSetup(false)} />;
    case "expired":
    case "failed":
      return (
        <>
          {connector.error && <p>{say(connector.error)}</p>}
          <div className="ex-acts">
            {connect(stage === "expired" ? "signInAgain" : "tryAgain")}
            {stage === "expired" ? <Button kind="plain" onPress={onLeave}>{t("disconnect")}</Button> : change}
          </div>
        </>
      );
    case "off":
      return (
        <>
          {connector.error && <Notice tone="warning">{say(connector.error)}</Notice>}
          <Facts items={factsOf(connector, t, say)} />
          <div className="ex-acts">{connect(connector.id === "browser" ? "turnOn" : "signIn")}{change}</div>
        </>
      );
  }
}

/** The honest question before an account is given: what it reads, what waits for a yes, where it goes. */
function factsOf(connector: Connector, t: Words, say: (both: Bilingual) => string): Fact[] {
  const web = connector.id === "browser";
  const asks = connector.readOnly ? [] : connector.capabilities.filter((one) => one.access === "write");
  return [
    ...connector.capabilities.filter((one) => one.access === "read").map((one): Fact => ({ id: one.id, mark: "does", text: say(one.label) })),
    ...asks.map((one): Fact => ({ id: one.id, mark: "asks", text: t("afterYes", { what: say(one.label) }) })),
    ...(connector.hosts.length > 0 ? [{ id: "hosts", mark: "does", text: <Hosts hosts={connector.hosts} /> } satisfies Fact] : []),
    { id: "never", mark: "never", text: t(web ? "neverPage" : asks.length ? "neverAlone" : "neverSend") },
  ];
}

function On({ connector, acts, onLeave }: { connector: Connector; acts: ConnectorActs; onLeave: () => void }) {
  const t = useT(connectorWords);
  const say = useSay();
  const locale = useLocale();
  const [changing, setChanging] = useState<string | null>(null);
  const writes = connector.capabilities.some((one) => one.access === "write");
  const items = connector.capabilities
    .filter((one) => one.access === "read" || !connector.readOnly)
    .map((one) => ({ id: one.id, access: one.access, label: say(one.label), on: one.enabled, busy: acts.busy === "patch" && changing === one.id }));
  return (
    <>
      {connector.error && <Notice tone="warning">{say(connector.error)}</Notice>}
      <Abilities
        items={items}
        onTurn={(id, on) => { setChanging(id); void acts.patch({ capabilities: { [id]: on } }); }}
        asks={writes && (
          // To prepare and send is another permission: the account may ask for a new sign-in.
          <Choice as="switch" label={t("prepare")} checked={!connector.readOnly} busy={acts.busy === "connect"} onChange={(on) => void (on ? acts.allowWriting() : acts.patch({ readOnly: true }))} />
        )}
      />
      {connector.lastUsedAt && <p className="ex-quiet">{t("lastUsed", { when: when(locale, connector.lastUsedAt) })}</p>}
      {connector.id !== "browser" && <div className="ex-acts"><Button onPress={onLeave}>{t("disconnect")}</Button></div>}
    </>
  );
}
