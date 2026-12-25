import { useState, type ReactNode } from "react";
import { Button, Dialog, type MenuItem } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";
import { toastError } from "../../client/say.js";
import { actions, client, useMe } from "../../client/store.js";
import { PairDialog } from "../devices/Devices.js";
import { go } from "../areas.js";

/** What is done to the whole of it, document and requests: the items of « More », and what they ask before they act. */
export function useWholeActs(sessionId: string, pages: boolean): { items: MenuItem[]; asked: ReactNode } {
  const t = useT(chatWords);
  // A phone was given one conversation: it cannot make or delete one.
  const may = useMe().scope.sessionId === null && pages;
  const [pairing, setPairing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    setBusy(true);
    try {
      await client().deleteSession(sessionId);
      setRemoving(false);
      go({ page: "home" });
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };
  const items: MenuItem[] = !may ? [] : [
    { id: "fresh", label: t("newSession"), icon: "add", onPress: () => void actions.newSession().then((made) => go({ page: "session", sessionId: made.id }), () => undefined) },
    { id: "pair", label: t("pair"), icon: "phone", onPress: () => setPairing(true) },
    { id: "remove", label: t("remove"), icon: "delete", danger: true, onPress: () => setRemoving(true) },
  ];
  const asked = (
    <>
      <PairDialog open={pairing} onClose={() => setPairing(false)} sessionId={sessionId} />
      <Dialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={t("removeTitle")}
        size="s"
        acts={
          <>
            <Button kind="plain" onPress={() => setRemoving(false)}>{t("keep")}</Button>
            <Button kind="danger" busy={busy} hold={{ how: t("removeHold"), again: t("removeAgain") }} onPress={() => void remove()}>{t("removeYes")}</Button>
          </>
        }
      >
        <p>{t("removeLine")}</p>
      </Dialog>
    </>
  );
  return { items, asked };
}
