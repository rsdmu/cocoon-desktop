import { useEffect, useRef, useState } from "react";
import type { DocKind, SessionSummary } from "@cocoon/shared";
import { toastError } from "../../client/say.js";
import { client, useLocale } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { useT, when } from "../../i18n/index.js";
import { Field, Icon, IconButton, Menu, Pixels, Row, type MenuItem } from "@cocoon/kit";
import { hrefOf } from "../areas.js";
import { nameOf, workOf } from "../names.js";

const KINDS = { text: "kindText", sheet: "kindSheet", slides: "kindSlides", email: "kindEmail", source: "kindSource" } as const satisfies Record<DocKind, string>;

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

interface ConversationProps { session: SessionSummary; /** One is asked whether to delete it. */ leaving: boolean; onDelete: (session: SessionSummary) => void }

/** One of them: its name, when. The whole row opens it. */
export function Conversation({ session, leaving, onDelete }: ConversationProps) {
  const t = useT(homeWords);
  const locale = useLocale();
  const [renaming, setRenaming] = useState(false);
  const more = useRef<HTMLSpanElement>(null);
  const work = workOf(session);
  const name = nameOf(session, t("untitled"));
  const kind = work ? KINDS[work.kind] : "kindNone";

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
    <span ref={more} data-more={session.id}>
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
      title={title}
      line={work && work.title !== name ? work.title : undefined}
      href={renaming ? undefined : hrefOf({ page: "session", sessionId: session.id })}
      end={!renaming && (
        <>
          <span className="hm-read">{t(kind)}</span>
          {session.pinned && <><Icon name="pin" /><span className="hm-read">{t("pinned")}</span></>}
          {session.running ? <><Pixels />{t("running")}</> : when(locale, session.updatedAt)}
        </>
      )}
      acts={menu}
      className={leaving ? "hm-row hm-leaving" : "hm-row"}
      data-testid="conversation"
    />
  );
}
