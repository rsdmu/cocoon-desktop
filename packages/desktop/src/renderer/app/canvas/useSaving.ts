import { useCallback, useEffect, useRef, useState } from "react";
import type { CanvasDoc, SaveInput } from "@cocoon/shared";
import { client, useSettings, useStore } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useSay, useT } from "../../i18n/index.js";
import { toast, type SaveMarkProps } from "@cocoon/kit";
import { formatOf, type ExportChoice } from "./work.js";

/** What the person is asked before or after a save. `stale`: the file changed since it was opened. */
export type Asking = { kind: "copy" } | { kind: "over" } | { kind: "stale"; path: string } | null;

/** In the usual format of its kind, unless it says another. */
export type Wish = Omit<SaveInput, "format"> & Partial<Pick<SaveInput, "format">>;

export interface Saving {
  state: SaveMarkProps["state"];
  busy: boolean;
  /** True a moment after a save, for the word « Saved » on the button. */
  done: boolean;
  /** A file of the person's own was written from it: « Save » writes it again. */
  again: boolean;
  asking: Asking;
  ask: (asking: Asking) => void;
  save: () => void;
  saveWith: (input: Wish) => Promise<boolean>;
  exportAs: (choice: ExportChoice, name: string) => void;
  print: () => void;
}

/** What the file could not take is said with its name, and stays until it is read. */
const told = (what: string, lost: string[]) =>
  ({ text: lost.length ? `${what}. ${lost.join(" ")}` : what, tone: lost.length ? "warning" : "success", stay: lost.length > 0 }) as const;

export function useSaving(doc: CanvasDoc): Saving {
  const t = useT(canvasWords);
  const say = useSay();
  const settings = useSettings();
  const host = useStore((s) => s.app?.host);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(false);
  const [asking, ask] = useState<Asking>(null);
  const running = useRef(false);
  const format = formatOf(doc.content);

  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(timer);
  }, [done]);

  const saveWith = useCallback(
    async (input: Wish): Promise<boolean> => {
      if (!format || running.current) return false;
      running.current = true;
      setBusy(true);
      setFailed(false);
      try {
        const result = await client().save(doc.id, { ...input, format: input.format ?? format });
        const path = result.receipt.targetPath;
        const folder = path.split(/[\\/]/).at(-2);
        setDone(true);
        ask(null);
        toast({
          ...told(folder ? t("savedIn", { file: result.fileName, folder }) : t("savedAs", { file: result.fileName }), result.receipt.unsupportedWarnings),
          act: host?.reveal ? { label: t("reveal"), onPress: () => void client().reveal(path).catch(() => undefined) } : undefined,
        });
        return true;
      } catch (error) {
        setFailed(true);
        const code = error instanceof ClientError ? error.code : "internal";
        if (code === "stale") {
          ask({ kind: "stale", path: input.path ?? doc.sourcePath ?? doc.savedPath ?? doc.title });
          return false;
        }
        const text = error instanceof ClientError ? say(error.words) : t("saveFailed");
        toast({
          text,
          tone: "danger",
          act: code === "not_allowed" || code === "not_found"
            ? { label: t("anotherFolder"), onPress: () => ask({ kind: "copy" }) }
            : { label: t("retry"), onPress: () => void saveWith(input) },
        });
        return false;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [doc.id, doc.savedPath, doc.sourcePath, doc.title, format, host?.reveal, say, t],
  );

  const marked = settings.exportStyle === "marked" && doc.content.kind === "text";
  const save = useCallback(() => {
    void saveWith(doc.savedPath ? { mode: "overwrite", path: doc.savedPath, marked } : { mode: "copy", marked });
  }, [doc.savedPath, marked, saveWith]);

  const print = useCallback(() => window.print(), []);

  const exportAs = useCallback(
    (choice: ExportChoice, name: string) => {
      if (choice.format === "pdf" && !host?.pdf) return print();
      client()
        .download(doc.id, choice.format, choice.marked)
        .then((lost) => toast(told(t("exported", { what: name }), lost)))
        .catch((error: unknown) =>
          toast({
            text: error instanceof ClientError ? say(error.words) : t("saveFailed"),
            tone: "danger",
            act: { label: t("retry"), onPress: () => exportAs(choice, name) },
          }),
        );
    },
    [doc.id, host?.pdf, print, say, t],
  );

  const state = busy ? "saving" : failed ? "failed" : (doc.savedPath || doc.sourcePath) && doc.revision === doc.savedRevision ? "saved" : "unsaved";
  return { state, busy, done, again: doc.savedPath !== null, asking, ask, save, saveWith, exportAs, print };
}
