import { useRef, useState } from "react";
import type { ContentAfter } from "@cocoon/shared";
import { Button, Choice, Dialog, Notice } from "@cocoon/kit";
import { client, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { settingsWords } from "../../i18n/settings.js";
import { Line } from "./Section.js";
import { useAttempt } from "./saving.js";

const NONE: ContentAfter[] = [];
const WORDS = {
  keep: ["removeKeep", "removeKeepLine"],
  days90: ["removeDays", "removeDaysLine"],
  delete: ["removeDelete", "removeDeleteLine"],
} as const;

/** Takes Cocoon off this computer. What the person made stays, unless they say otherwise here. Only where the window can do it. */
export function RemoveLine() {
  const t = useT(settingsWords);
  const attempt = useAttempt();
  const choices = useStore((s) => s.app?.host.removal ?? NONE);
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState<ContentAfter>("keep");
  const [state, setState] = useState<"ask" | "going" | "busy" | "failed">("ask");
  const going = useRef(false);
  if (!choices.length) return null;

  const ask = () => {
    setContent("keep");
    setState("ask");
    setOpen(true);
  };
  const remove = async () => {
    if (going.current) return;
    going.current = true;
    setState("going");
    const answer = await attempt(() => client().removeApp(content));
    // Done, Cocoon quits by itself: nothing here can be pressed until then.
    if (answer?.ok) return;
    going.current = false;
    setState(answer ? answer.why : "ask");
  };

  return (
    <Line name={t("remove")}>
      <Button onPress={ask}>{t("removeYes")}</Button>
      <Dialog
        open={open}
        onClose={() => !going.current && setOpen(false)}
        title={t("removeAsk")}
        size="s"
        acts={
          <>
            <Button kind="plain" why={state === "going" ? t("removing") : undefined} onPress={() => setOpen(false)}>{t("cancel")}</Button>
            <Button key={content} kind="danger" busy={state === "going"} hold={content === "delete" ? { how: t("removeHold"), again: t("holdAgain") } : undefined} onPress={() => void remove()}>
              {t("removeYes")}
            </Button>
          </>
        }
      >
        <p>{t("removeToo")}</p>
        <div role="radiogroup" aria-label={t("removeWhat")}>
          {choices.map((one) => (
            <Choice key={one} as="radio" name="content" label={t(WORDS[one][0])} hint={t(WORDS[one][1])} checked={content === one} onChange={() => !going.current && setContent(one)} />
          ))}
        </div>
        {(state === "busy" || state === "failed") && <Notice tone="warning">{t(state === "busy" ? "removeBusy" : "removeFailed")}</Notice>}
      </Dialog>
    </Line>
  );
}
