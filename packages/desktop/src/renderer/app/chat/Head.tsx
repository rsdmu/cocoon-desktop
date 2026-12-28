import { useEffect, useRef, useState } from "react";
import type { Recording, SessionDetail } from "@cocoon/shared";
import { IconButton, Menu, isComposing } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";
import { toastError } from "../../client/say.js";
import { client, useMe } from "../../client/store.js";
import { go, type ChatPlace } from "../areas.js";
import { MeetingActs, useMeetingItems } from "../voice/Meeting.js";
import { useWholeActs } from "./acts.js";

const MAX_NAME = 120;

/** Made anew at each opening, so that the name is whole and selected. It can change by itself while one writes: the words typed stay. */
function NameField({ name, onEnd }: { name: string; /** The new name, or null when it stays. */ onEnd: (title: string | null) => void }) {
  const t = useT(chatWords);
  const [value, setValue] = useState(name);
  // The field may be told that it loses the focus as it goes: it ends once.
  const ended = useRef(false);
  const end = (title: string | null) => {
    if (ended.current) return;
    ended.current = true;
    onEnd(title && title !== name ? title : null);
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
      onBlur={() => end(value.trim())}
      onKeyDown={(event) => {
        if (isComposing(event.nativeEvent)) return;
        if (event.key === "Enter") {
          // Else the same key presses the name, which has the focus by then, and opens the field again.
          event.preventDefault();
          end(value.trim());
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          end(null);
        }
      }}
    />
  );
}

/** The name is its own field: press it, write, Enter. Escape gives the old one back. */
function Name({ detail, writing, setWriting, may }: { detail: SessionDetail; writing: boolean; setWriting: (on: boolean) => void; may: boolean }) {
  const t = useT(chatWords);
  const name = detail.title || t("untitled");
  const button = useRef<HTMLButtonElement>(null);
  const wrote = useRef(false);

  useEffect(() => {
    // Only if the focus fell with the field: a press elsewhere keeps its own.
    if (!writing && wrote.current && document.activeElement === document.body) button.current?.focus();
    wrote.current = writing;
  }, [writing]);

  if (writing) {
    return (
      <NameField name={name} onEnd={(title) => {
        setWriting(false);
        if (title) client().patchSession(detail.id, { title }).catch(toastError);
      }} />
    );
  }
  const words = <span className="ch-name-words">{name}</span>;
  return (
    <h2 className="ch-name">
      {may ? <button ref={button} type="button" title={name} aria-label={t("renameThis", { name })} onClick={() => setWriting(true)}>{words}</button> : <span title={name}>{words}</span>}
    </h2>
  );
}

/** The head of a page that is only words: the way back, its name, « More ». */
export function Head({ detail, meeting, place }: { detail: SessionDetail; meeting?: Recording | null; place: ChatPlace }) {
  const t = useT(chatWords);
  const me = useMe();
  const [writing, setWriting] = useState(false);
  /** A phone was given one conversation: it cannot name it, and has no home. */
  const whole = me.scope.sessionId === null;
  const pages = place !== "word";
  const { items, asked } = useWholeActs(detail.id, pages);
  const sound = useMeetingItems(meeting);
  return (
    <header className="ch-head">
      {pages && whole && <IconButton icon="back" label={t("back")} onPress={() => go({ page: "home" })} />}
      <Name detail={detail} writing={writing} setWriting={setWriting} may={whole} />
      {detail.memory === false && <span className="ch-without">{t("withoutMemory")}</span>}
      {meeting && <MeetingActs meeting={meeting} />}
      {whole && (
        <Menu
          label={t("menu")}
          side="bottom-end"
          items={[...sound.items, { id: "rename", label: t("rename"), icon: "edit", onPress: () => setWriting(true) }, ...items]}
          trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("more")} expanded={expanded} onPress={onPress} />}
        />
      )}
      {asked}
      {sound.asked}
    </header>
  );
}
