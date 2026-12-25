import { useState } from "react";
import { Button, Dialog, Field } from "@cocoon/kit";
import { actions, client, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { useAttempt } from "./saving.js";

export type Asking = "save" | "folder" | "file";

/** What a person calls a folder: its last name. */
export const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** Where it is, without its whole path: « Documents › Cocoon ». */
export const placeOf = (path: string) => path.split(/[\\/]/).filter(Boolean).slice(-2).join(" › ") || path;

/** The system's own picker when the window has one, else a path to paste. */
export function usePicker() {
  const attempt = useAttempt();
  const native = useStore((s) => s.app?.host.nativePicker);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState<Asking | null>(null);
  const keep = (saveFolder: string) => actions.patchSettings({ saveFolder }).then(() => true, () => false);

  const choose = async (what: Asking) => {
    if (!native) return setAsking(what);
    setBusy(what);
    const picked = await attempt(() => client().pick(what === "file" ? "file" : "folder"));
    if (what === "save" && picked?.picked[0]) await keep(picked.picked[0]);
    setBusy(null);
  };
  const give = async (path: string) => {
    const grant = await attempt(() => client().grantPath(path, asking === "file" ? "file" : "folder"));
    if (!grant) return false;
    return asking === "save" ? keep(grant.path) : true;
  };
  return { asking, busy, choose, give, close: () => setAsking(null) };
}

export function PathDialog({ asking, onClose, onPath }: { asking: Asking; onClose: () => void; onPath: (path: string) => Promise<boolean> }) {
  const t = useT(settingsWords);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const label = asking === "file" ? t("filePath") : t("folderPath");
  const title = { save: t("saveFolder"), folder: t("addFolder"), file: t("addFile") }[asking];

  const send = async () => {
    const text = path.trim();
    if (!text || busy) return;
    setBusy(true);
    const done = await onPath(text);
    setBusy(false);
    if (done) onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      size="m"
      acts={
        <>
          <Button kind="plain" onPress={onClose}>{t("cancel")}</Button>
          <Button kind="solid" busy={busy} why={path.trim() ? undefined : label} onPress={() => void send()}>{asking === "save" ? t("choose") : t("allow")}</Button>
        </>
      }
    >
      <Field label={label} hint={t("pathHint")} value={path} onChange={setPath} onEnter={() => void send()} autoFocus autoComplete="off" />
    </Dialog>
  );
}
