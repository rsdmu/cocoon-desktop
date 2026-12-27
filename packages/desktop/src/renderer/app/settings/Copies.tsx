import { useEffect, useState } from "react";
import type { ReplacedCopies } from "@cocoon/shared";
import { Button, toast } from "@cocoon/kit";
import { client, useLocale } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Line } from "./Section.js";
import { size } from "./format.js";
import { useAttempt } from "./saving.js";

/** What Cocoon kept of the files it replaced: how much room it takes, and the way to delete it. Not there when there is none. */
export function CopiesLine() {
  const t = useT(settingsWords);
  const locale = useLocale();
  const attempt = useAttempt();
  const [copies, setCopies] = useState<ReplacedCopies | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let gone = false;
    // Without an answer nothing is offered: there is nothing the person can do about it here.
    client().copies().then((found) => !gone && setCopies(found), () => undefined);
    return () => {
      gone = true;
    };
  }, []);
  if (!copies?.files) return null;

  const remove = async () => {
    setBusy(true);
    const left = await attempt(() => client().deleteCopies());
    setBusy(false);
    if (!left) return;
    setCopies(left);
    toast(left.files ? { text: t("copiesLeft"), tone: "danger" } : { text: t("deleted"), tone: "success" });
  };
  return (
    <Line name={t("copies")} line={t("copiesLine", { size: size(locale, copies.bytes) })}>
      <Button kind="danger" busy={busy} hold={{ how: t("holdHow"), again: t("holdAgain") }} onPress={() => void remove()}>
        {t("delete")}
        <span className="unseen">: {t("copies")}</span>
      </Button>
    </Line>
  );
}
