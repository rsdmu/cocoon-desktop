import { useEffect, useRef, useState } from "react";
import type { DocKind, DocSummary, SessionSummary } from "@cocoon/shared";
import { toastError } from "../../client/say.js";
import { client, useLocale } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { shellWords } from "../../i18n/shell.js";
import { useT, when } from "../../i18n/index.js";
import { Field, Icon, IconButton, Menu, Pixels, Row, type IconName, type MenuItem } from "@cocoon/kit";
import { hrefOf } from "../areas.js";

const KINDS = {
  text: ["text-doc", "kindText"], sheet: ["sheet", "kindSheet"], slides: ["slides", "kindSlides"], email: ["email", "kindEmail"], source: ["scan", "kindSource"],
} as const satisfies Record<DocKind, readonly [IconName, string]>;
const TALK = ["chat", "kindNone"] as const;

/** The work shown on the left when it is opened, else the last one of the conversation. */
function workOf(session: SessionSummary): DocSummary | null {
  return session.docs.find((doc) => doc.id === session.activeDocId) ?? session.docs.at(-1) ?? null;
}

/** The name nobody gave says nothing: the work says more. */
const UNNAMED = new Set<string>(["", shellWords.en.untitled, shellWords.fr.untitled]);
export function nameOf(session: SessionSummary): string | undefined {
  const title = session.title.trim();
  return UNNAMED.has(title) ? workOf(session)?.title || title || undefined : title;
}

/** Enter or leaving the field keeps the name; Escape gives the old one back. */
function Rename({ session, name, onEnd }: { session: SessionSummary; name: string; onEnd: (byKeyboard: boolean) => void }) {
  const t = useT(homeWords);
  const [title, setTitle] = useState(name);
  const ended = useRef(false);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => place.current?.querySelector("input")?.select(), []);
  const end = (keep: boolean, byKeyboard: boolean) => {
    if (ended.current) return;
    ended.current = true;
    const next = title.trim();
    if (keep && next && next !== session.title) client().patchSession(session.id, { title: next }).catch(toastError);
    onEnd(byKeyboard);
  };
  return (
    <div
      ref={place}
      className="hm-rename"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        end(false, true);
      }}
    >
      <Field bare label={t("newName")} value={title} onChange={setTitle} onEnter={() => end(true, true)} onBlur={() => end(true, false)} autoFocus autoComplete="off" />
    </div>
  );
}

interface ConversationProps { session: SessionSummary; onDelete: (session: SessionSummary) => void }

/** One conversation: the kind of its work, its name, when. The whole row opens it. */
export function Conversation({ session, onDelete }: ConversationProps) {
  const t = useT(homeWords);
  const locale = useLocale();
  const [renaming, setRenaming] = useState(false);
  const more = useRef<HTMLSpanElement>(null);
  const work = workOf(session);
  const name = nameOf(session) ?? t("untitled");
  const [icon, kind] = work ? KINDS[work.kind] : TALK;

  const items: MenuItem[] = [
    { id: "rename", label: t("rename"), icon: "edit", onPress: () => setRenaming(true) },
    {
      id: "pin", label: t(session.pinned ? "unpin" : "pin"), icon: "pin",
      onPress: () => void client().patchSession(session.id, { pinned: !session.pinned }).catch(toastError),
    },
    { id: "line", kind: "line" },
    { id: "delete", label: t("delete"), icon: "delete", danger: true, onPress: () => onDelete(session) },
  ];
  const menu = (
    <span ref={more}>
      <Menu
        label={t("more", { name })}
        side="bottom-end"
        items={items}
        trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={t("more", { name })} expanded={expanded} onPress={onPress} />}
      />
    </span>
  );
  const title = renaming ? (
    <Rename
      session={session}
      name={name}
      onEnd={(byKeyboard) => {
        setRenaming(false);
        if (byKeyboard) more.current?.querySelector("button")?.focus();
      }}
    />
  ) : name;
  return (
    <Row
      start={<Icon name={icon} />}
      title={title}
      href={renaming ? undefined : hrefOf({ page: "session", sessionId: session.id })}
      end={!renaming && (
        <>
          <span className="hm-read">{t(kind)}</span>
          {session.pinned && <><Icon name="pin" /><span className="hm-read">{t("pinned")}</span></>}
          {session.running ? <><Pixels />{t("running")}</> : when(locale, session.updatedAt)}
        </>
      )}
      acts={menu}
      className="hm-row"
      data-testid="conversation"
    />
  );
}
