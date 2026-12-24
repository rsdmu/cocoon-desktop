import { useEffect, useState } from "react";
import type { Block } from "@cocoon/shared";
import { client } from "../../../client/store.js";
import { textWords } from "../../../i18n/text-editor.js";
import { useT } from "../../../i18n/index.js";
import { Field, IconButton, Notice, Skeleton } from "@cocoon/kit";
import type { BlockActs } from "./BlockView.js";

type Image = Extract<Block, { type: "image" }>;

export function Picture({ docId, block }: { docId: string; block: Image }) {
  const t = useT(textWords);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    let url = "";
    setFailed(false);
    client().assetUrl(docId, block.assetId).then(
      (made) => { if (gone) URL.revokeObjectURL(made); else { url = made; setSrc(made); } },
      () => { if (!gone) setFailed(true); },
    );
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [docId, block.assetId]);
  return (
    <figure className="cv-figure">
      {failed ? <Notice tone="warning">{t("imageFailed")}{block.alt ? ` ${block.alt}` : ""}</Notice>
        : src ? <img src={src} alt={block.alt} draggable={false} onError={() => setFailed(true)} />
          : <Skeleton shape="card" label={t("imageWait")} />}
      {block.caption ? <figcaption>{block.caption}</figcaption> : null}
    </figure>
  );
}

/** An image is an island in the text: a stop of the keyboard, with its description under it when it is chosen. */
export function ImageView({ docId, block, acts }: { docId: string; block: Image; acts: BlockActs }) {
  const t = useT(textWords);
  const [open, setOpen] = useState(false);
  return (
    <div
      className="cv-image"
      onFocus={() => { setOpen(true); acts.core.selectBlock(block.id); }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    >
      <div
        data-stop=""
        className="cv-image-stop"
        role="group"
        tabIndex={0}
        aria-label={block.alt || t("imageNoWord")}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); acts.remove(block.id); }
          if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter") {
            event.preventDefault();
            acts.leave(block.id, event.key === "ArrowUp" ? -1 : 1);
          }
        }}
      >
        <Picture docId={docId} block={block} />
      </div>
      {open ? (
        <div className="cv-image-fields" data-own="">
          <Field label={t("alt")} hint={t("altHint")} value={block.alt} onChange={(alt) => acts.core.setBlock({ ...block, alt, author: "user" })} />
          <Field label={t("caption")} value={block.caption ?? ""} onChange={(caption) => acts.core.setBlock({ ...block, caption: caption || undefined, author: "user" })} />
          <IconButton icon="delete" label={t("imageDelete")} onPress={() => acts.remove(block.id)} />
        </div>
      ) : null}
    </div>
  );
}
