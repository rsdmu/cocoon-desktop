import { useState } from "react";
import type { FileGrant } from "@cocoon/shared";
import { Button, Icon, IconButton, List, Row, toast } from "@cocoon/kit";
import { client, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { PathDialog, usePicker } from "./Paths.js";
import { Group, Section } from "./Section.js";
import { useAttempt } from "./saving.js";

const NONE: FileGrant[] = [];
const nameOf = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/** What Cocoon may open, and the way to take it back. */
export function Files() {
  const t = useT(settingsWords);
  const attempt = useAttempt();
  const picker = usePicker();
  const grants = useStore((s) => s.app?.grants) ?? NONE;
  const [busy, setBusy] = useState<string | null>(null);

  const revoke = async (grant: FileGrant) => {
    setBusy(grant.id);
    const done = await attempt(() => client().revokeGrant(grant.id).then(() => true));
    setBusy(null);
    if (done) toast({ text: t("revoked", { name: nameOf(grant.path) }) });
  };

  return (
    <Section title={t("allowed")}>
      <Group line={t("allowedLine")}>
        {grants.length > 0 ? (
          <List label={t("allowed")} lined>
            {grants.map((grant) => (
              <Row
                key={grant.id}
                className="st-grant"
                start={<Icon name={grant.kind === "directory" ? "folder" : "file"} />}
                title={nameOf(grant.path)}
                line={<span className="st-path">{grant.readOnly ? `${t("readOnly")} · ${grant.path}` : grant.path}</span>}
                end={<IconButton icon="close" label={t("revoke", { name: nameOf(grant.path) })} busy={busy === grant.id} onPress={() => void revoke(grant)} />}
              />
            ))}
          </List>
        ) : null}
        <div className="st-acts">
          <Button busy={picker.busy === "folder"} onPress={() => void picker.choose("folder")}>{t("addFolder")}</Button>
          <Button busy={picker.busy === "file"} onPress={() => void picker.choose("file")}>{t("addFile")}</Button>
        </div>
      </Group>
      {picker.asking ? <PathDialog asking={picker.asking} onClose={picker.close} onPath={picker.give} /> : null}
    </Section>
  );
}
