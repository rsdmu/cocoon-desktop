import { useState } from "react";
import type { Connector } from "@cocoon/shared";
import { Button, Field, Icon, Status } from "@cocoon/kit";
import { useSay, useT } from "../../i18n/index.js";
import { connectorWords } from "../../i18n/connectors.js";
import { CopyButton } from "./CopyButton.js";
import { administratorText } from "./state.js";
import type { ConnectorActs } from "./useConnector.js";

/** Most people have none of these values: first the way to ask for them, then their fields.
 * Given once. The gateway never sends one back, so a filled one only says « Set ». */
export function Setup({ connector, acts, onSaved, onCancel }: { connector: Connector; acts: ConnectorActs; onSaved: () => void; onCancel?: () => void }) {
  const t = useT(connectorWords);
  const say = useSay();
  const [values, setValues] = useState<Record<string, string>>({});
  const [replacing, setReplacing] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState(false);
  const fields = connector.setup ?? [];
  const missing = (field: (typeof fields)[number]) => field.required && !field.filled && !values[field.key]?.trim();
  const message = administratorText(connector, t, say);

  const save = async () => {
    setTried(true);
    if (fields.some(missing)) return;
    // An optional value replaced by nothing is taken away; an empty needed one changes nothing.
    const given = fields.flatMap(({ key, required, filled }) => {
      const value = values[key]?.trim();
      return value || (value === "" && filled && !required) ? [[key, value]] : [];
    });
    if (given.length === 0) return onSaved();
    const saved = await acts.setup(Object.fromEntries(given));
    if (!saved) return;
    setValues({});
    onSaved();
  };

  // Until a value is written or kept, what one can do is ask.
  const none = !fields.some((field) => field.filled || values[field.key]);
  // Its place is chosen once: nothing moves under the finger at the first letter.
  const [askFirst] = useState(none);
  const ask = refused
    ? <Field as="area" readOnly label={t("adminText")} value={message} onChange={() => undefined} />
    : <div><CopyButton kind={none ? "solid" : "plain"} text={message} label={t("adminCopy")} onRefused={() => setRefused(true)} /></div>;

  return (
    <>
      {askFirst && ask}
      <form className="cx-form" noValidate autoComplete="off" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        {fields.map((field) => {
          const label = say(field.label);
          if (field.filled && !(field.key in values)) {
            return (
              <div className="cx-set" key={field.key}>
                <span className="cx-set-name">{label}</span>
                <Status tone="success" label={t("set")} />
                <Button kind="plain" onPress={() => { setReplacing(field.key); setValues((was) => ({ ...was, [field.key]: "" })); }}>
                  <span aria-hidden="true">{t("replace")}</span>
                  <span className="ex-heard">{t("replaceOf", { label })}</span>
                </Button>
              </div>
            );
          }
          return (
            <Field
              key={field.key}
              label={field.required ? label : t("optional", { label })}
              type={field.secret ? "password" : "text"}
              autoComplete={field.secret ? "new-password" : "off"}
              required={field.required}
              autoFocus={replacing === field.key}
              value={values[field.key] ?? ""}
              wrong={tried && missing(field) ? t("setupNeeded") : undefined}
              onChange={(value) => setValues((was) => ({ ...was, [field.key]: value }))}
            />
          );
        })}
        <div className="ex-acts">
          <Button kind={none ? "quiet" : "solid"} type="submit" busy={acts.busy === "setup"}>{t("setupSave")}</Button>
          {onCancel && <Button kind="plain" onPress={onCancel}>{t("cancel")}</Button>}
        </div>
      </form>
      {!askFirst && ask}
      <details className="ex-more">
        <summary><Icon name="chevron-right" />{t("setupWhere")}</summary>
        <dl className="ex-stack cx-where">
          {fields.map((field) => <div key={field.key}><dt>{say(field.label)}</dt><dd>{say(field.help)}</dd></div>)}
        </dl>
      </details>
    </>
  );
}
