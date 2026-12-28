import { useRef } from "react";
import { Icon, IconButton, Menu, Pixels, Tooltip, type MenuItem } from "@cocoon/kit";
import { composerWords } from "../../../i18n/composer.js";
import { useT } from "../../../i18n/index.js";

interface AddProps {
  /** On home, before what one adds: the ways to begin. */
  begin?: MenuItem[];
  last?: MenuItem[];
  busy?: boolean;
  /** The window has the system's own picker; else the browser's. */
  nativePicker: boolean;
  onPick: (kind: "file" | "folder") => void;
  onFiles: (files: File[]) => void;
  onSign: (sign: "@" | "/") => void;
}

interface SendProps {
  /** An answer is coming: the send button stops it. */
  running: boolean;
  still: boolean;
  stopping: boolean;
  ready: boolean;
  onStop: () => void;
  sendKeys: string;
  whyId?: string;
  /** What it does when it is not to send. */
  name?: string;
}

/** The one way to add to the words. « @ » and « / », written in the field, are the short way. */
export function Add({ begin, last = [], busy, nativePicker, onPick, onFiles, onSign }: AddProps) {
  const t = useT(composerWords);
  const files = useRef<HTMLInputElement>(null);
  const items: MenuItem[] = [
    ...(begin ?? []),
    { id: "file", label: t("attachFiles"), icon: "file", onPress: () => (nativePicker ? onPick("file") : files.current?.click()) },
    ...(nativePicker ? [{ id: "folder", label: t("attachFolder"), icon: "folder" as const, onPress: () => onPick("folder") }] : []),
    { id: "mention", label: t(begin ? "groupAccounts" : "mention"), icon: "link", keys: "@", onPress: () => onSign("@") },
    // A command is about a document: on home there is none yet.
    ...(begin ? [] : [{ id: "command", label: t("command"), icon: "puzzle" as const, keys: "/", onPress: () => onSign("/") }]),
    ...last,
  ];
  return (
    <span className="ch-add">
      <Menu
        label={t("attach")} side={begin ? "bottom-start" : "top-start"} items={items}
        trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="add" label={t("attach")} busy={busy} onPress={onPress} expanded={expanded} />}
      />
      <input
        ref={files} type="file" multiple hidden data-testid="composer-files"
        onChange={(event) => {
          onFiles(Array.from(event.target.files ?? []));
          // The same file can be chosen again after it was removed.
          event.target.value = "";
        }}
      />
    </span>
  );
}

/** An icon at the end of the line: it sends, and stops the answer that comes. */
export function Send({ running, still, stopping, ready, onStop, sendKeys, whyId, name: own }: SendProps) {
  const t = useT(composerWords);
  const name = running ? t("stop") : own ?? t("send");
  return (
    <Tooltip text={name} keys={running ? undefined : sendKeys} side="top">
      <button
        type={running ? "button" : "submit"}
        className="ch-send"
        data-ready={ready || running || undefined}
        data-still={still || stopping || undefined}
        aria-label={stopping ? t("stopping") : name}
        aria-disabled={running ? stopping || undefined : !ready || undefined}
        aria-describedby={whyId}
        onClick={(event) => {
          if (!running) return;
          // The answer can end during this very press: the button must not send then.
          event.preventDefault();
          if (!stopping) onStop();
        }}
        data-testid={running ? "composer-stop" : "composer-send"}
      >
        {still || stopping ? <Pixels /> : <Icon name={running ? "halt" : "send"} size="l" />}
      </button>
    </Tooltip>
  );
}
