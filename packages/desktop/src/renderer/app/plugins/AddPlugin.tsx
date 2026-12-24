import { useState } from "react";
import type { Plugin } from "@cocoon/shared";
import { client, useLocale, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { pluginWords } from "../../i18n/plugins.js";
import { Button, Dialog, Field, FileDrop, Notice, Progress } from "@cocoon/kit";
import { wordsOf } from "./acts.js";

interface AddPluginProps {
  onClose: () => void;
  /** It is on this computer now and waits for its review. */
  onAdded: (plugin: Plugin) => void;
}

type Step = { at: "choose" } | { at: "upload"; name: string; part: number } | { at: "check" };

export function AddPlugin({ onClose, onAdded }: AddPluginProps) {
  const t = useT(pluginWords);
  const locale = useLocale();
  const picker = useStore((s) => s.app?.host.nativePicker ?? false);
  const [step, setStep] = useState<Step>({ at: "choose" });
  const [wrong, setWrong] = useState<{ title?: string; text: string } | null>(null);
  const [path, setPath] = useState("");

  async function install(find: () => Promise<{ path: string } | { uploadId: string } | null>) {
    setWrong(null);
    let checking = false;
    try {
      const input = await find();
      if (!input) return setStep({ at: "choose" });
      checking = true;
      setStep({ at: "check" });
      onAdded(await client().installPlugin(input));
    } catch (error) {
      setStep({ at: "choose" });
      // Only a refusal of the plugin itself is its author's to correct.
      setWrong({ title: checking ? t("add_wrong") : undefined, text: wordsOf(error, locale) });
    }
  }

  function takeFile(file: File | undefined) {
    if (!file) return;
    void install(async () => {
      setStep({ at: "upload", name: file.name, part: 0 });
      const { uploadId } = await client().upload(file, (part) => setStep({ at: "upload", name: file.name, part }));
      return { uploadId };
    });
  }

  function takeFolder() {
    void install(async () => {
      const { picked } = await client().pick("folder");
      return picked[0] ? { path: picked[0] } : null;
    });
  }

  const typed = path.trim();
  const takePath = () => {
    if (typed) void install(async () => ({ path: typed }));
  };

  return (
    <Dialog open onClose={onClose} title={t("add")} data-testid="plugin-add">
      <div className="ex-stack">
        {wrong ? (
          <Notice tone="danger" title={wrong.title}>
            {wrong.text}
          </Notice>
        ) : null}
        {step.at === "choose" ? (
          <>
            <FileDrop
              label={t("add_drop")}
              accept=".zip,application/zip"
              onFiles={(files) => takeFile(files[0])}
            />
            {picker ? (
              <Button icon="folder" onPress={takeFolder} full>{t("add_folder")}</Button>
            ) : (
              <div className="pg-path">
                <Field label={t("add_path")} value={path} onChange={setPath} onEnter={takePath} autoComplete="off" />
                {typed ? <Button icon="folder" onPress={takePath}>{t("add_path_act")}</Button> : null}
              </div>
            )}
          </>
        ) : (
          <Progress
            label={step.at === "upload" ? t("add_uploading", { name: step.name }) : t("add_checking")}
            value={step.at === "upload" ? step.part : null}
          />
        )}
      </div>
    </Dialog>
  );
}
