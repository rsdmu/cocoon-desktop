import { useState } from "react";
import type { CanvasDoc } from "@cocoon/shared";
import { client, useSettings, useStore } from "../../client/store.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useT } from "../../i18n/index.js";
import { Button, Choice, Dialog, Field } from "@cocoon/kit";
import type { Saving } from "./useSaving.js";
import { fileNameOf, originalFormat } from "./work.js";
import "./SaveDialog.css";

/** The three questions of a save: where a copy goes, whether the original is replaced, what to do with a file that moved on. */
export function SaveDialog({ doc, saving, onOpenAgain }: { doc: CanvasDoc; saving: Saving; onOpenAgain: (path: string) => void }) {
  const { asking, ask, busy, saveWith } = saving;
  const close = () => ask(null);
  if (asking?.kind === "copy") return <CopyDialog doc={doc} saving={saving} />;
  if (asking?.kind === "over" && doc.sourcePath) {
    const path = doc.sourcePath;
    return (
      <Ask
        kind="over"
        file={fileNameOf(path)}
        busy={busy}
        onClose={close}
        onFirst={close}
        onSolid={() => void saveWith({ mode: "overwrite", path, format: originalFormat(doc) ?? undefined })}
      />
    );
  }
  if (asking?.kind === "stale") {
    const { path } = asking;
    return (
      <Ask
        kind="stale"
        file={fileNameOf(path)}
        busy={busy}
        onClose={close}
        onFirst={() => {
          close();
          onOpenAgain(path);
        }}
        onSolid={() => void saveWith({ mode: "copy" })}
      />
    );
  }
  return null;
}

interface AskProps {
  kind: "over" | "stale";
  file: string;
  busy: boolean;
  onClose: () => void;
  onFirst: () => void;
  onSolid: () => void;
}

function Ask({ kind, file, busy, onClose, onFirst, onSolid }: AskProps) {
  const t = useT(canvasWords);
  const over = kind === "over";
  return (
    <Dialog
      open
      size="s"
      title={t(over ? "overTitle" : "staleTitle")}
      onClose={onClose}
      acts={
        <>
          <Button kind="plain" onPress={onFirst}>{t(over ? "cancel" : "openAgain")}</Button>
          <Button kind="solid" busy={busy} onPress={onSolid}>{t(over ? "save" : "saveCopy")}</Button>
        </>
      }
      data-testid={`cv-ask-${kind}`}
    >
      <div className="cv-ask">
        <p>{t(over ? "overLine" : "staleLine", { file })}</p>
        {over && <p className="cv-ask-second">{t("overBackup")}</p>}
      </div>
    </Dialog>
  );
}

function CopyDialog({ doc, saving }: { doc: CanvasDoc; saving: Saving }) {
  const t = useT(canvasWords);
  const settings = useSettings();
  const picker = useStore((s) => s.app?.host.nativePicker ?? false);
  const [marked, setMarked] = useState(settings.exportStyle === "marked");
  const usual = settings.saveFolder;
  const [folder, setFolder] = useState(usual);

  const text = doc.content.kind === "text";
  const save = () => void saving.saveWith({ mode: "copy", path: folder.trim() === usual ? undefined : folder.trim() || undefined, marked: text ? marked : undefined });
  const choose = () =>
    void client()
      .pick("folder")
      .then(({ picked }) => picked[0] && setFolder(picked[0]))
      .catch(() => undefined);

  return (
    <Dialog
      open
      size="m"
      title={t("copyTitle")}
      onClose={() => saving.ask(null)}
      acts={
        <>
          <Button kind="plain" onPress={() => saving.ask(null)}>{t("cancel")}</Button>
          <Button kind="solid" busy={saving.busy} onPress={save}>{t("saveCopy")}</Button>
        </>
      }
      data-testid="cv-ask-copy"
    >
      <div className="cv-ask">
        <div className="cv-ask-folder">
          <Field
            label={t("folder")}
            value={folder}
            onChange={setFolder}
            hint={folder.trim() ? undefined : t("folderHint")}
            onEnter={save}
          />
          {picker && <Button icon="folder" onPress={choose}>{t("chooseFolder")}</Button>}
        </div>
        {text && <Choice as="switch" label={t("marked")} hint={t("markedHint")} checked={marked} onChange={setMarked} />}
      </div>
    </Dialog>
  );
}
