import { useSettings } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Button, Dialog, KeyHint } from "@cocoon/kit";
import { go } from "../areas.js";

const GROUPS = [
  { title: "groupMove", keys: [["newSession", "keyNew"], ["open", "keyOpen"], ["focusChat", "keyChat"], ["focusCanvas", "keyCanvas"], ["search", "keySearch"]] },
  { title: "groupWork", keys: [["send", "keySend"], ["save", "keySave"], ["undo", "keyUndo"], ["redo", "keyRedo"], ["acceptChange", "keyAccept"], ["rejectChange", "keyReject"]] },
] as const;

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT(shellWords);
  const { shortcuts } = useSettings();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("shortcuts")}
      acts={
        <Button
          kind="plain"
          onPress={() => {
            onClose();
            go({ page: "settings", section: "shortcuts" });
          }}
        >
          {t("change")}
        </Button>
      }
    >
      <div className="sh-keys">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3>{t(group.title)}</h3>
            <dl>
              {group.keys.filter(([id]) => shortcuts[id]).map(([id, label]) => (
                <div key={id}>
                  <dt>{t(label)}</dt>
                  <dd><KeyHint keys={shortcuts[id]} /></dd>
                </div>
              ))}
              {group.title === "groupMove" && (
                <div>
                  <dt>{t("keyHelp")}</dt>
                  <dd><KeyHint keys="?" /></dd>
                </div>
              )}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
