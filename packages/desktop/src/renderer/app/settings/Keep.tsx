import { useState } from "react";
import type { Settings } from "@cocoon/shared";
import { Button, Dialog, Field } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Line } from "./Section.js";
import type { Saver } from "./saving.js";

type Days = Settings["keepHistoryDays"];
/** « Until I delete them » is longer than any number of days. */
const ALWAYS = "always";
const long = (days: Days): number => days ?? Infinity;

/** How long conversations are kept. Less time deletes some: that is asked first. */
export function KeepLine({ kept, onSave }: { kept: Days; onSave: Saver["save"] }) {
  const t = useT(settingsWords);
  const [asked, setAsked] = useState<NonNullable<Days> | null>(null);
  const choose = (days: Days) => {
    if (days !== null && days < long(kept)) setAsked(days);
    else if (long(days) > long(kept)) void onSave({ keepHistoryDays: days });
  };
  return (
    <Line name={t("keep")}>
      <Field
        as="select"
        bare
        label={t("keep")}
        value={kept === null ? ALWAYS : String(kept)}
        options={[
          { value: ALWAYS, label: t("keepAlways") },
          { value: "365", label: t("keep365") },
          { value: "90", label: t("keep90") },
          { value: "30", label: t("keep30") },
          { value: "0", label: t("keep0") },
        ]}
        onChange={(value) => choose(value === ALWAYS ? null : (Number(value) as Days))}
      />
      <Dialog
        open={asked !== null}
        onClose={() => setAsked(null)}
        title={t("keepAsk")}
        size="s"
        acts={
          <>
            <Button kind="plain" onPress={() => setAsked(null)}>{t("cancel")}</Button>
            <Button
              kind="danger"
              onPress={() => {
                if (asked !== null) void onSave({ keepHistoryDays: asked });
                setAsked(null);
              }}
            >
              {t("keepYes")}
            </Button>
          </>
        }
      >
        <p>{asked ? t("keepAskDays", { n: asked }) : t("keepAskNone")}</p>
      </Dialog>
    </Line>
  );
}
