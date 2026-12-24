import { useState } from "react";
import type { Plugin } from "@cocoon/shared";
import { useSay, useT } from "../../i18n/index.js";
import { pluginWords } from "../../i18n/plugins.js";
import { Button, Choice, Field } from "@cocoon/kit";

interface SettingsFormProps {
  plugin: Plugin;
  busy: boolean;
  onSave: (values: Record<string, string | boolean>) => Promise<boolean>;
}

/** The form is written by the manifest. Only what the person touched is sent. */
export function SettingsForm({ plugin, busy, onSave }: SettingsFormProps) {
  const t = useT(pluginWords);
  const say = useSay();
  const [draft, setDraft] = useState<Record<string, string | boolean>>({});
  const [done, setDone] = useState(false);
  const settings = plugin.manifest.settings ?? [];

  function put(key: string, value: string | boolean) {
    setDone(false);
    setDraft((now) => ({ ...now, [key]: value }));
  }

  async function save(values: Record<string, string | boolean>) {
    if (!Object.keys(values).length || !(await onSave(values))) return;
    setDone(true);
    // Words typed while it was saved are kept.
    setDraft((now) => Object.fromEntries(Object.entries(now).filter(([key, value]) => values[key] !== value)));
  }

  return (
    <form
      className="pg-settings"
      onSubmit={(event) => {
        event.preventDefault();
        void save(draft);
      }}
    >
      {settings.map((one) => {
        const kept = plugin.settingsValues[one.key] ?? one.default;
        if (one.type === "toggle") {
          return (
            <Choice
              key={one.key}
              as="switch"
              label={say(one.label)}
              checked={Boolean(draft[one.key] ?? kept)}
              onChange={(value) => put(one.key, value)}
            />
          );
        }
        const secret = one.type === "secret";
        const filled = Boolean(kept);
        const shown = secret ? "" : String(kept ?? "");
        return (
          <div key={one.key} className="pg-setting">
            <Field
              label={say(one.label)}
              type={secret ? "password" : "text"}
              autoComplete={secret ? "new-password" : "off"}
              required={one.required}
              value={String(draft[one.key] ?? shown)}
              onChange={(value) => put(one.key, value)}
              hint={secret && filled ? t("secret_kept") : one.required && !filled ? t("required") : undefined}
            />
            {secret && filled ? (
              <Button kind="plain" onPress={() => void save({ [one.key]: "" })}>{t("secret_forget")}</Button>
            ) : null}
          </div>
        );
      })}
      <div>
        <Button type="submit" busy={busy} done={done} past={t("saved")}>{t("save")}</Button>
      </div>
    </form>
  );
}
