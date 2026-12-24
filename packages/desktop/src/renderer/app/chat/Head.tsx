import { useEffect, useRef, useState } from "react";
import type { SessionDetail } from "@cocoon/shared";
import { Button, Dialog, IconButton, Menu, useOneSide, type MenuItem } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";
import { toastError } from "../../client/say.js";
import { actions, client, useMe } from "../../client/store.js";
import { PairDialog } from "../devices/Devices.js";
import { go, type ChatPlace } from "../areas.js";
import { runCommand } from "../shell/commands.js";

const MAX_NAME = 120;

/** The name is its own field: press it, write, Enter. Escape gives the old one back. */
function Name({ detail, writing, setWriting, may, shown }: { detail: SessionDetail; writing: boolean; setWriting: (on: boolean) => void; may: boolean; /** Beside the work, whose name stands already on the same line, it is only read out. */ shown: boolean }) {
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

  if (!writing && !shown) return <><h2 className="ch-read">{name}</h2><span className="ch-name" /></>;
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
        if (event.nativeEvent.isComposing) return;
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

export function Head({ detail, place }: { detail: SessionDetail; place: ChatPlace }) {
  const t = useT(chatWords);
  const me = useMe();
  const [writing, setWriting] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const head = useRef<HTMLElement>(null);
  const narrow = useOneSide();
  /** A phone was given one conversation: it cannot name, make or delete one. */
  const whole = me.scope.sessionId === null;
  const pages = whole && place !== "word";

  // The shell puts the conversation away when the focus is in it: once the menu has given it back.
  const collapse = () => void window.setTimeout(() => {
    head.current?.querySelector("button")?.focus();
    runCommand("focusChat");
  }, 0);
  const remove = async () => {
    setBusy(true);
    try {
      await client().deleteSession(detail.id);
      setRemoving(false);
      if (place !== "word") go({ page: "home" });
    } catch (error) {
      toastError(error);
    } finally {
      setBusy(false);
    }
  };
  const items: MenuItem[] = [
    ...(pages ? [{ id: "new", label: t("newSession"), icon: "add" as const, onPress: () => void actions.newSession().then((made) => go({ page: "session", sessionId: made.id }), () => undefined) }] : []),
    { id: "rename", label: t("rename"), icon: "edit", onPress: () => setWriting(true) },
    ...(pages ? [{ id: "pair", label: t("pair"), icon: "phone" as const, onPress: () => setPairing(true) }] : []),
    // On one side at a time, the switch of the shell does it.
    ...(place === "beside" && !narrow ? [{ id: "collapse", label: t("collapse"), icon: "collapse" as const, onPress: collapse }] : []),
    ...(pages ? [{ id: "line", kind: "line" as const }, { id: "remove", label: t("remove"), icon: "delete" as const, danger: true, onPress: () => setRemoving(true) }] : []),
  ];
  return (
    <header ref={head} className="ch-head">
      <Name detail={detail} writing={writing} setWriting={setWriting} may={whole} shown={place !== "beside" || narrow} />
      <div className="ch-head-acts">
        {whole && (
          <Menu
            label={t("menu")}
            side="bottom-end"
            items={items}
            trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("more")} expanded={expanded} onPress={onPress} />}
          />
        )}
      </div>
      <PairDialog open={pairing} onClose={() => setPairing(false)} sessionId={detail.id} />
      <Dialog
        open={removing}
        onClose={() => setRemoving(false)}
        title={t("removeTitle")}
        size="s"
        acts={
          <>
            <Button kind="plain" onPress={() => setRemoving(false)}>{t("keep")}</Button>
            <Button kind="danger" busy={busy} onPress={() => void remove()}>{t("removeYes")}</Button>
          </>
        }
      >
        <p>{t("removeLine")}</p>
      </Dialog>
    </header>
  );
}
