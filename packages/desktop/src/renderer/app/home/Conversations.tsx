import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { SessionSummary } from "@cocoon/shared";
import { toastError } from "../../client/say.js";
import { client, useLocale, useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { plural, useT } from "../../i18n/index.js";
import { Button, List, Search, State } from "@cocoon/kit";
import { answerCommands } from "../shell/commands.js";
import { nameOf, workOf } from "../names.js";
import { Conversation } from "./Conversation.js";

/** What one was doing lately; past that, the list is searched. */
const FIRST = 8;
const PAUSE = 200;
const NONE: SessionSummary[] = [];

/** Pinned first, then the latest. */
function inOrder(sessions: readonly SessionSummary[]): SessionSummary[] {
  return [...sessions].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** What one reads in the list: its name, and the one of its document. */
const isNamed = (session: SessionSummary, query: string) => {
  const name = plain(`${nameOf(session, "")} ${workOf(session)?.title ?? ""}`);
  return plain(query).split(/\s+/).every((word) => name.includes(word));
};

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
  const shown = useMemo(() => inOrder(query && answer ? sessions.filter((s) => answer.ids.has(s.id) || isNamed(s, answer.query)) : sessions), [sessions, query, answer]);
  return { shown, failed, settled: Boolean(query) && answer?.query === query, again: () => setRound((n) => n + 1) };
}

interface AskDeleteProps { session: SessionSummary; onKeep: () => void; onDeleted: () => void }

/**
 * At the foot of the page, where every question is, with its row marked in the list: nothing covers
 * what one is about to lose. It does not trap; Escape keeps.
 */
function AskDelete({ session, onKeep, onDeleted }: AskDeleteProps) {
  const t = useT(homeWords);
  const id = useId();
  const bar = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  // After the menu it was asked from has given the focus back.
  useEffect(() => {
    const frame = requestAnimationFrame(() => bar.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [session.id]);
  const remove = () => {
    setBusy(true);
    client().deleteSession(session.id).then(onDeleted, (error) => { setBusy(false); toastError(error); });
  };
  return (
    <div
      ref={bar}
      className="hm-ask"
      role="alertdialog"
      aria-modal={false}
      aria-labelledby={id}
      tabIndex={-1}
      data-testid="delete-ask"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || busy) return;
        event.stopPropagation();
        onKeep();
      }}
    >
      <div className="hm-ask-in">
        <p id={id}>{t("deleteAsk", { name: nameOf(session, t("untitled")) })} <span>{t("deleteStays")}</span></p>
        <div className="hm-ask-acts">
          <Button kind="plain" onPress={onKeep}>{t("keep")}</Button>
          <Button kind="danger" busy={busy} hold={{ how: "", again: t("deleteAgain") }} onPress={remove}>{t("deleteHold")}</Button>
        </div>
      </div>
    </div>
  );
}

/** What was done before, the latest first. Its search opens from the bar of the page. */
export function Conversations() {
  const t = useT(homeWords);
  const locale = useLocale();
  const sessions = useStore((s) => s.app?.sessions ?? NONE);
  const [searching, setSearching] = useState(false);
  const [typed, setTyped] = useState("");
  const [all, setAll] = useState(false);
  const [leaving, setLeaving] = useState<SessionSummary | null>(null);
  const [said, setSaid] = useState("");
  const place = useRef<HTMLElement>(null);
  const from = useRef<Element | null>(null);
  /** The place in the list of the one that may go. */
  const stood = useRef(0);
  const query = typed.trim();
  const { shown, failed, settled, again } = useFound(query, sessions);
  const visible = all || query ? shown : shown.slice(0, FIRST);
  const asked = leaving && sessions.find((one) => one.id === leaving.id);

  useEffect(
    () => answerCommands((command) => {
      if (command !== "search") return false;
      const field = place.current?.querySelector<HTMLElement>("input[type='search']");
      if (field) field.focus();
      else from.current = document.activeElement;
      setSearching(true);
      return true;
    }),
    [],
  );
  const endSearch = () => {
    setTyped("");
    setSearching(false);
    if (from.current instanceof HTMLElement) from.current.focus();
  };

  const rows = () => [...(place.current?.querySelectorAll<HTMLElement>(".hm-row") ?? [])];
  const ask = (session: SessionSummary) => {
    // Read now: the news that it is gone may come before the answer.
    stood.current = rows().findIndex((row) => row.querySelector(`[data-more="${session.id}"]`));
    setLeaving(session);
  };
  const keep = () => {
    place.current?.querySelector<HTMLElement>(`[data-more="${leaving?.id}"] button`)?.focus();
    setLeaving(null);
  };
  const deleted = () => {
    setLeaving(null);
    setSaid(t("deleted"));
    requestAnimationFrame(() => {
      const left = rows();
      // The keyboard goes to the row that takes its place.
      (left[Math.min(stood.current, left.length - 1)]?.querySelector<HTMLElement>("a") ?? document.getElementById("main"))?.focus({ preventScroll: true });
    });
  };

  let body;
  if (failed) body = <State kind="failed" scene="none" title={t("searchFailed")} acts={<Button onPress={again}>{t("retry")}</Button>} />;
  else if (settled && !shown.length) body = <p className="hm-none">{t("noResultTitle", { q: query })}</p>;
  else {
    body = (
      <List label={t("conversations")} lined>
        {visible.map((session) => <Conversation key={session.id} session={session} leaving={session.id === asked?.id} onDelete={ask} />)}
      </List>
    );
  }

  return (
    <section ref={place} className="hm-section">
      <h2 className="hm-read">{t("conversations")}</h2>
      {searching && (
        <div
          className="hm-search"
          onKeyDown={(event) => {
            // The first Escape empties the field.
            if (event.key === "Escape" && !typed && !event.defaultPrevented) endSearch();
          }}
        >
          <Search label={t("search")} value={typed} onChange={setTyped} autoFocus found={settled ? plural(locale, shown.length, t("foundOne"), t("found")) : undefined} />
        </div>
      )}
      {body}
      {visible.length < shown.length && (
        <Button kind="plain" className="hm-all" onPress={() => setAll(true)}>{t("showAll", { n: shown.length })}</Button>
      )}
      <p className="hm-read" role="status">{said}</p>
      {asked && <AskDelete session={asked} onKeep={keep} onDeleted={deleted} />}
    </section>
  );
}
