import { useEffect, useMemo, useState } from "react";
import type { SessionSummary } from "@cocoon/shared";
import { toastError } from "../../client/say.js";
import { client, useLocale, useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { plural, useT } from "../../i18n/index.js";
import { Button, Dialog, List, Search, State, toast } from "@cocoon/kit";
import { Conversation, workOf } from "./Conversation.js";

/** What one was doing lately; past that, the list is searched. */
const FIRST = 8;
const PAUSE = 200;
const NONE: SessionSummary[] = [];

/** Pinned first, then the latest. */
function inOrder(sessions: readonly SessionSummary[]): SessionSummary[] {
  return [...sessions].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * The gateway searches inside the conversations too. Its answer gives which ones; how they are now
 * comes from the store, so that a rename or a deletion shows at once.
 */
function useFound(query: string, sessions: SessionSummary[]) {
  const [answer, setAnswer] = useState<{ query: string; ids: Set<string> } | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    setFailed(false);
    if (!query) return setAnswer(null);
    let old = false;
    const timer = setTimeout(() => {
      client().sessions(query).then(
        (found) => !old && setAnswer({ query, ids: new Set(found.map((s) => s.id)) }),
        () => !old && setFailed(true),
      );
    }, PAUSE);
    return () => { old = true; clearTimeout(timer); };
  }, [query, round]);
  const shown = useMemo(() => inOrder(query && answer ? sessions.filter((s) => answer.ids.has(s.id)) : sessions), [sessions, query, answer]);
  return { shown, failed, settled: Boolean(query) && answer?.query === query, again: () => setRound((n) => n + 1) };
}

function DeleteDialog({ session, onClose }: { session: SessionSummary; onClose: () => void }) {
  const t = useT(homeWords);
  const [busy, setBusy] = useState(false);
  const name = session.title.trim() || workOf(session)?.title || t("untitled");
  const remove = () => {
    setBusy(true);
    client().deleteSession(session.id).then(
      () => { onClose(); toast({ text: t("deleted") }); },
      (error) => { setBusy(false); toastError(error); },
    );
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("deleteTitle")}
      size="s"
      data-testid="delete-dialog"
      acts={
        <>
          <Button kind="plain" onPress={onClose}>{t("keep")}</Button>
          <Button kind="danger" busy={busy} hold={{ how: t("deleteHold"), again: t("deleteAgain") }} onPress={remove}>{t("delete")}</Button>
        </>
      }
    >
      <p>{t("deleteLine", { name })}</p>
    </Dialog>
  );
}

export function Conversations() {
  const t = useT(homeWords);
  const locale = useLocale();
  const sessions = useStore((s) => s.app?.sessions ?? NONE);
  const [typed, setTyped] = useState("");
  const [all, setAll] = useState(false);
  const [deleting, setDeleting] = useState<SessionSummary | null>(null);
  const query = typed.trim();
  const { shown, failed, settled, again } = useFound(query, sessions);

  // A short list needs neither a name nor a search.
  const many = sessions.length > FIRST || typed !== "";
  const visible = all || query ? shown : shown.slice(0, FIRST);

  let body;
  if (failed) body = <State kind="failed" scene="none" title={t("searchFailed")} acts={<Button onPress={again}>{t("retry")}</Button>} />;
  else if (settled && !shown.length) {
    body = <State kind="empty" scene="none" title={t("noResultTitle", { q: query })} acts={<Button onPress={() => setTyped("")}>{t("clearSearch")}</Button>} />;
  } else {
    body = <List label={t("conversations")} lined>{visible.map((session) => <Conversation key={session.id} session={session} onDelete={setDeleting} />)}</List>;
  }

  return (
    <section className="hm-section">
      <header className={many ? undefined : "hm-read"}>
        <h2>{t("conversations")}</h2>
        {many && (
          <Search
            label={t("search")}
            placeholder={t("searchShort")}
            value={typed}
            onChange={setTyped}
            found={settled ? plural(locale, shown.length, t("foundOne"), t("found")) : undefined}
          />
        )}
      </header>
      {body}
      {visible.length < shown.length && (
        <Button kind="plain" className="hm-all" onPress={() => setAll(true)}>{t("showAll", { n: shown.length })}</Button>
      )}
      {deleting && <DeleteDialog session={deleting} onClose={() => setDeleting(null)} />}
    </section>
  );
}
