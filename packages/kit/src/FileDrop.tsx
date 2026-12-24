import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { fieldWords } from "./words/fields.js";
import { useKitWords } from "./words.js";
import { Button } from "./Button.js";
import { Icon } from "./Icon.js";
import { namedTypes, sortFiles, type Refused } from "./fileRules.js";
import type { FileDropProps } from "./props.js";
import "./FileDrop.css";

/** More refusals than this are counted, not listed. */
const NAMED = 3;

const holdsFiles = (event: DragEvent) => [...event.dataTransfer.types].includes("Files");

/**
 * Where files are given: a zone that takes a drop, and one button for the keyboard and the finger.
 * A file of the wrong type is not given to the page: it is named here with its reason.
 */
export function FileDrop({ label, hint, accept = "", multiple = false, busy = false, onFiles, onPick, className, style }: FileDropProps) {
  const t = useKitWords(fieldWords);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState<Refused[]>([]);
  // Entered and not left: a drag passes over the children of the zone too.
  const [over, setOver] = useState(0);

  // A drag that ends elsewhere, or is dropped on the page, tells the zone nothing.
  useEffect(() => {
    if (!over) return;
    const end = () => setOver(0);
    window.addEventListener("drop", end, true);
    window.addEventListener("dragend", end, true);
    return () => {
      window.removeEventListener("drop", end, true);
      window.removeEventListener("dragend", end, true);
    };
  }, [over]);

  const give = (files: File[]) => {
    if (busy || !files.length) return;
    const sorted = sortFiles(files, accept, multiple);
    setRefused(sorted.refused);
    if (sorted.taken.length) onFiles(sorted.taken);
  };

  const open = () => {
    if (busy) return;
    setRefused([]);
    if (onPick) onPick();
    else input.current?.click();
  };

  const why = ({ file, because }: Refused) => {
    if (because === "count") return t("oneOnly", { name: file.name });
    const types = namedTypes(accept);
    return types ? t("wrongTypeOf", { name: file.name, types }) : t("wrongType", { name: file.name });
  };

  return (
    <div
      role="group"
      aria-label={label}
      aria-describedby={hint ? `${id}-hint` : undefined}
      aria-busy={busy || undefined}
      className={["ct-drop", over > 0 && !busy && "is-over", className].filter(Boolean).join(" ")}
      style={style}
      onDragEnter={(event) => {
        if (!holdsFiles(event)) return;
        event.preventDefault();
        setOver((n) => n + 1);
      }}
      onDragOver={(event) => {
        if (!holdsFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = busy ? "none" : "copy";
      }}
      onDragLeave={(event) => {
        if (holdsFiles(event)) setOver((n) => Math.max(0, n - 1));
      }}
      onDrop={(event) => {
        if (!holdsFiles(event)) return;
        // Also while it is busy: the browser would leave the page to show the file.
        event.preventDefault();
        setOver(0);
        give([...event.dataTransfer.files]);
      }}
    >
      <input
        ref={input}
        type="file"
        hidden
        accept={accept || undefined}
        multiple={multiple}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Emptied, or the browser would not tell of the same file chosen again.
          event.target.value = "";
          give(files);
        }}
      />
      <p className="ct-drop-words" aria-hidden="true">{label}</p>
      <Button icon="upload" busy={busy} onPress={open} aria-describedby={hint ? `${id}-hint` : undefined}>
        {t(multiple ? "chooseFiles" : "chooseFile")}
      </Button>
      {hint && <p className="ct-drop-hint" id={`${id}-hint`}>{hint}</p>}
      <div className="ct-drop-told" role="status">
        {busy && <p>{t("adding")}</p>}
        {!busy && refused.length > 0 && (
          <ul>
            {refused.slice(0, NAMED).map((one, at) => <li key={at}><Icon name="warning" /><span>{why(one)}</span></li>)}
            {refused.length > NAMED && <li>{t("moreRefused", { n: refused.length - NAMED })}</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
