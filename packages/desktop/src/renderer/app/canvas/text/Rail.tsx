import { useRef } from "react";
import { createPortal } from "react-dom";
import { newId } from "@cocoon/shared";
import { client } from "../../../client/store.js";
import { textWords } from "../../../i18n/text-editor.js";
import { useSay, useT } from "../../../i18n/index.js";
import { Dialog, IconButton, toast, useNarrow, useRoving } from "@cocoon/kit";
import { ClientError } from "../../../client/types.js";
import { voiceWords } from "../../../i18n/voice.js";
import { Speak } from "../../voice/Speak.js";
import { VoiceSetup } from "../../voice/VoiceSetup.js";
import { useRailSlot } from "../context.js";
import type { EditorCore, Tools } from "./core.js";
import { Marks } from "./Marks.js";
import { insertBlocks } from "./model.js";
import { actAt, StyleMenu } from "./StyleMenu.js";
import { useSpeakIn } from "./useSpeakIn.js";

const LARGEST = 20 * 1024 * 1024;
const KINDS = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** Older versions of Word show an empty frame for a WebP: it goes in as a PNG. */
async function forWord(picked: File): Promise<File> {
  if (picked.type !== "image/webp") return picked;
  const drawn = await createImageBitmap(picked);
  const sheet = document.createElement("canvas");
  sheet.width = drawn.width;
  sheet.height = drawn.height;
  sheet.getContext("2d")!.drawImage(drawn, 0, 0);
  drawn.close();
  const png = await new Promise<Blob | null>((done) => sheet.toBlob(done, "image/png"));
  if (!png) throw new Error("no PNG");
  return new File([png], picked.name.replace(/\.webp$/i, "") + ".png", { type: "image/png" });
}

interface Props { core: EditorCore; tools: Tools }

/**
 * What a caret can ask for: the style of its block, a table, an image. The marks come to the
 * selection; on a phone, whose own menu stands there, they come here in place of what is inserted.
 */
export function Rail({ core, tools }: Props) {
  const t = useT(textWords);
  const say = useSay();
  const slot = useRailSlot();
  const narrow = useNarrow();
  const file = useRef<HTMLInputElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  useRoving(pane, { axis: "horizontal" });
  const voice = useT(voiceWords);
  const speak = useSpeakIn(core, pane);
  if (!slot) return null;

  const table = () => actAt(core, () => insertBlocks(core.blocks, core.sel!, [
    { id: newId("b"), type: "table", headers: ["", "", ""], rows: [["", "", ""], ["", "", ""]], author: "user" },
  ]));
  const image = async (picked: File) => {
    if (!KINDS.includes(picked.type)) return void toast({ text: t("imageKind"), tone: "warning" });
    if (picked.size > LARGEST) return void toast({ text: t("imageLarge"), tone: "warning" });
    try {
      const { uploadId } = await client().upload(await forWord(picked));
      actAt(core, () => insertBlocks(core.blocks, core.sel!, [{ id: newId("b"), type: "image", assetId: uploadId, alt: "", author: "user" }]));
    } catch (error) {
      toast({ text: error instanceof ClientError ? say(error.words) : t("imageFailed"), tone: "danger" });
    }
  };

  return createPortal(
    // A press on a tool leaves the caret where it is; the keyboard still reaches every tool.
    <div ref={pane} data-anchor-edge="" className="cv-glass cv-tools" role="toolbar" aria-label={t("tools")} aria-orientation="horizontal" onMouseDown={(event) => event.preventDefault()}>
      <StyleMenu core={core} tools={tools} side={narrow ? "top-start" : "bottom-start"}
        trigger={({ name, ...own }) => <IconButton {...own} icon="heading" label={name ? `${t("style")}, ${name}` : t("style")} />} />
      {narrow && !tools.collapsed && !tools.inCell ? <Marks core={core} tools={tools} /> : (
        <>
          <IconButton icon="table" label={t("table")} onPress={table} />
          <IconButton icon="image" label={t("image")} onPress={() => file.current?.click()} />
        </>
      )}
      {/* A cell has its own words, which the voice does not reach. */}
      {speak.has && (!tools.inCell || speak.state !== "off") && <Speak state={speak.state} level={speak.level} onStart={speak.start} onStop={speak.stop} />}
      <span className="unseen" role="status">{speak.told}</span>
      <Dialog open={speak.setup} size="m" title={voice("speak")} onClose={speak.closeSetup}><VoiceSetup onClose={speak.closeSetup} /></Dialog>
      <input ref={file} type="file" accept={KINDS.join(",")} hidden tabIndex={-1}
        onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ""; if (picked) void image(picked); }} />
    </div>,
    slot,
  );
}
