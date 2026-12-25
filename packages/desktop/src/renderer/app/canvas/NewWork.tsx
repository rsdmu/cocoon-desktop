import { useState } from "react";
import type { DocKind } from "@cocoon/shared";
import { client, useLocale, useStore } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useSay, useT } from "../../i18n/index.js";
import { FileDrop, Icon, List, Row, State, toast } from "@cocoon/kit";
import { openFiles, pickAndOpen } from "../shell/openFiles.js";
import { KIND_ICON } from "./work.js";
import "./NewWork.css";

const ACCEPT = ".docx,.xlsx,.pptx,.pdf,.eml,.txt,.md,.csv,.png,.jpg,.jpeg,.webp,.tif,.tiff";
const KINDS = [
  { kind: "text", word: "newText" },
  { kind: "sheet", word: "newSheet" },
  { kind: "slides", word: "newSlides" },
  { kind: "email", word: "newEmail" },
] as const satisfies ReadonlyArray<{ kind: DocKind; word: string }>;

interface Props { sessionId: string; canEdit: boolean; /** In a dialog the title is already said. */ bare?: boolean; onOpened?: () => void }

/** A conversation without work: start one of four, or open a file. */
export function NewWork({ sessionId, canEdit, bare = false, onOpened }: Props) {
  const t = useT(canvasWords);
  const say = useSay();
  const locale = useLocale();
  const picker = useStore((s) => s.app?.host.nativePicker ?? false);
  const [busy, setBusy] = useState<DocKind | "file" | null>(null);

  if (!canEdit) {
    return (
      <div className="cv-centre">
        <State kind="empty" scene="desk" title={t("emptyView")} line={t("emptyViewLine")} />
      </div>
    );
  }

  const start = (kind: DocKind) => {
    if (busy) return;
    setBusy(kind);
    client()
      .openDoc(sessionId, { kind })
      .then(() => onOpened?.())
      .catch((error: unknown) => toast({ text: error instanceof ClientError ? say(error.words) : t("loadFailed"), tone: "danger" }))
      .finally(() => setBusy(null));
  };
  const read = (work: Promise<boolean>) => {
    setBusy("file");
    void work.then((opened) => {
      setBusy(null);
      // Nothing opened: the choice stays, to make another.
      if (opened) onOpened?.();
    });
  };

  return (
    <div className="cv-new" data-bare={bare || undefined}>
      {!bare && <h1>{t("newTitle")}</h1>}
      <List label={t("newTitle")} lined>
        {KINDS.map(({ kind, word }) => (
          <Row key={kind} title={t(word)} start={<Icon name={KIND_ICON[kind]} />} onPress={() => start(kind)} data-testid={`cv-new-${kind}`} />
        ))}
      </List>
      <FileDrop
        label={t("drop")}
        hint={t("dropHint")}
        accept={ACCEPT}
        multiple
        busy={busy === "file"}
        onFiles={(files) => read(openFiles(sessionId, files, locale))}
        onPick={picker ? () => read(pickAndOpen(sessionId, true, locale)) : undefined}
      />
      <p className="unseen" role="status">{busy ? t("opening") : ""}</p>
    </div>
  );
}
