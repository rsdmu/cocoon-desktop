import { useCallback, useEffect, useState } from "react";
import type { CanvasDoc, HistoryEntry } from "@cocoon/shared";
import { actions, client, useLocale } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useSay, useT, when } from "../../i18n/index.js";
import { Button, List, Panel, Row, Skeleton, State, toast, useNarrow } from "@cocoon/kit";

type Read = { state: "wait" } | { state: "failed" } | { state: "here"; entries: HistoryEntry[] };

/** The versions of the work, the last one first: when, what, and who. */
export function History({ doc, open, readOnly, onClose }: { doc: CanvasDoc; open: boolean; readOnly: boolean; onClose: () => void }) {
  const t = useT(canvasWords);
  const say = useSay();
  const locale = useLocale();
  const narrow = useNarrow();
  const [read, setRead] = useState<Read>({ state: "wait" });
  const [busy, setBusy] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const again = useCallback(() => {
    setRead({ state: "wait" });
    setTurn((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!open) return;
    let here = true;
    client()
      .history(doc.id)
      .then((entries) => here && setRead({ state: "here", entries: [...entries].sort((a, b) => b.at.localeCompare(a.at)) }))
      .catch(() => here && setRead({ state: "failed" }));
    return () => {
      here = false;
    };
  }, [open, doc.id, doc.revision, doc.savedRevision, turn]);

  const restore = (entry: HistoryEntry) => {
    setBusy(entry.id);
    client()
      .restore(doc.id, entry.id)
      .then(() =>
        toast({
          text: t("restored"),
          tone: "success",
          act: { label: t("undo"), onPress: () => void actions.undo(doc.id).catch(() => undefined) },
        }),
      )
      .catch((error: unknown) => toast({ text: error instanceof ClientError ? say(error.words) : t("historyFailed"), tone: "danger" }))
      .finally(() => setBusy(null));
  };

  const by = (entry: HistoryEntry) => (entry.kind === "file" ? t("by_file") : entry.by ? t(`by_${entry.by}`) : null);

  return (
    <Panel open={open} onClose={onClose} title={t("history")} mode={narrow ? "over" : "docked"} className="cv-history">
      {read.state === "wait" && <Skeleton shape="row" lines={4} label={t("historyWait")} />}
      {read.state === "failed" && (
        <State kind="failed" scene="none" title={t("historyFailed")} acts={<Button onPress={again}>{t("retry")}</Button>} />
      )}
      {read.state === "here" && read.entries.length === 0 && <State kind="empty" scene="none" title={t("historyEmpty")} line={t("historyEmptyLine")} />}
      {read.state === "here" && read.entries.length > 0 && (
        <List label={t("history")} lined>
          {read.entries.map((entry) => (
            <Row
              key={entry.id}
              title={say(entry.label)}
              line={[by(entry), when(locale, entry.at)].filter(Boolean).join(" · ")}
              acts={
                readOnly ? undefined : (
                  <Button kind="plain" busy={busy === entry.id} onPress={() => restore(entry)}>
                    {t("restore")}
                  </Button>
                )
              }
            />
          ))}
        </List>
      )}
    </Panel>
  );
}
