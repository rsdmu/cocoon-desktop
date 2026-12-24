import { useState } from "react";
import type { Settings } from "@cocoon/shared";
import { Button, Segment, toast } from "@cocoon/kit";
import { actions, client, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Go, Line, More } from "./Section.js";
import { useAttempt, useReset, type Saver } from "./saving.js";

/** It stays open while one goes to a deeper place and comes back. */
let wasOpen = false;

export function Advanced({ settings, onSave }: { settings: Settings; onSave: Saver["save"] }) {
  const t = useT(settingsWords);
  const attempt = useAttempt();
  const reset = useReset(settings);
  const allowed = useStore((s) => s.app?.grants.length ?? 0);
  const [open, setOpen] = useState(wasOpen);
  const [deleting, setDeleting] = useState(false);

  const deleteAll = async () => {
    setDeleting(true);
    const done = await attempt(() => client().deleteAllSessions().then(() => true));
    setDeleting(false);
    if (!done) return;
    toast({ text: t("deleted"), tone: "success" });
    await actions.refresh();
  };

  return (
    <More
      label={t("advanced")}
      open={open}
      onOpen={(now) => {
        wasOpen = now;
        setOpen(now);
      }}
    >
      <div className="st-lines">
        <Line name={t("chatSide")}>
          <Segment
            label={t("chatSide")}
            value={settings.chatSide}
            items={[{ id: "left", label: t("left") }, { id: "right", label: t("right") }]}
            onChange={(id) => void onSave({ chatSide: id as Settings["chatSide"] })}
          />
        </Line>
        <Line name={t("exportStyle")}>
          <Segment
            label={t("exportStyle")}
            value={settings.exportStyle}
            items={[{ id: "clean", label: t("exportClean") }, { id: "marked", label: t("exportMarked") }]}
            onChange={(id) => void onSave({ exportStyle: id as Settings["exportStyle"] })}
          />
        </Line>
        <Go name={t("allowed")} value={allowed} to={{ page: "settings", section: "files" }} />
        <Go name={t("shortcuts")} to={{ page: "settings", section: "shortcuts" }} />
        <Line name={t("resetAll")}>
          <Button onPress={() => void reset()}>{t("reset")}</Button>
        </Line>
        <Line name={t("deleteAll")} line={t("deleteAllLine")}>
          <Button kind="danger" busy={deleting} hold={{ how: t("holdHow"), again: t("holdAgain") }} onPress={() => void deleteAll()}>{t("delete")}</Button>
        </Line>
      </div>
    </More>
  );
}
