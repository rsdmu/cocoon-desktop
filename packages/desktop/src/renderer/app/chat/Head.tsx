import { useEffect, useRef, useState } from "react";
import type { SessionDetail } from "@cocoon/shared";
import { IconButton, Menu, isComposing } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";
import { toastError } from "../../client/say.js";
import { client, useMe } from "../../client/store.js";
import { go, type ChatPlace } from "../areas.js";
import { useWholeActs } from "./acts.js";

const MAX_NAME = 120;

/** The name is its own field: press it, write, Enter. Escape gives the old one back. */
function Name({ detail, writing, setWriting, may }: { detail: SessionDetail; writing: boolean; setWriting: (on: boolean) => void; may: boolean }) {
  const t = useT(chatWords);
  const name = detail.title || t("untitled");
  const [value, setValue] = useState(name);
  const button = useRef<HTMLButtonElement>(null);
  const wrote = useRef(false);

  useEffect(() => {
    if (writing) {
      setValue(name);
      wrote.current = true;
    } else if (wrote.current) {
      wrote.current = false;
      // Only if the focus fell with the field: a press elsewhere keeps its own.
      if (document.activeElement === document.body) button.current?.focus();
    }
    // The name can change by itself while one writes: the words typed stay.
  }, [writing]);

  if (!writing) {
    const words = <span className="ch-name-words">{name}</span>;
    return (
      <h2 className="ch-name">
        {may ? <button ref={button} type="button" title={name} aria-label={t("renameThis", { name })} onClick={() => setWriting(true)}>{words}</button> : <span title={name}>{words}</span>}
      </h2>
    );
  }
  const keep = () => {
    setWriting(false);
    const title = value.trim();
    if (title && title !== name) client().patchSession(detail.id, { title }).catch(toastError);
  };
  return (
    <input
      className="ch-name-field"
      aria-label={t("nameField")}
      value={value}
      maxLength={MAX_NAME}
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => writing && keep()}
      onKeyDown={(event) => {
        if (isComposing(event.nativeEvent)) return;
        if (event.key === "Enter") {
          // Else the same key presses the name, which has the focus by then, and opens the field again.
          event.preventDefault();
          keep();
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          setWriting(false);
        }
      }}
    />
  );
}

/** The head of a page that is only words: the way back, its name, « More ». */
export function Head({ detail, place }: { detail: SessionDetail; place: ChatPlace }) {
  const t = useT(chatWords);
  const me = useMe();
  const [writing, setWriting] = useState(false);
  /** A phone was given one conversation: it cannot name it, and has no home. */
  const whole = me.scope.sessionId === null;
  const pages = place !== "word";
  const { items, asked } = useWholeActs(detail.id, pages);
  return (
    <header className="ch-head">
      {pages && whole && <IconButton icon="back" label={t("back")} onPress={() => go({ page: "home" })} />}
      <Name detail={detail} writing={writing} setWriting={setWriting} may={whole} />
      {whole && (
        <Menu
          label={t("menu")}
          side="bottom-end"
          items={[{ id: "rename", label: t("rename"), icon: "edit", onPress: () => setWriting(true) }, ...items]}
          trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("more")} expanded={expanded} onPress={onPress} />}
        />
      )}
      {asked}
    </header>
  );
}
