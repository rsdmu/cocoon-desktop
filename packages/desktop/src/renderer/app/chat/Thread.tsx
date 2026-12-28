import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ChatMessage, SessionDetail } from "@cocoon/shared";
import { Button } from "@cocoon/kit";
import { useLocale, useStore } from "../../client/store.js";
import { plural, useT } from "../../i18n/index.js";
import { chatWords, counted } from "../../i18n/chat.js";
import { sought, soughtSeen } from "../areas.js";
import { plainText } from "./markdown.js";
import { Message } from "./Message.js";
import "./Thread.css";

/** This near its end, the thread follows what comes. */
const NEAR_PX = 48;
/** Long enough to find it with the eye. */
const SOUGHT_MS = 3000;

function byMessage<T extends { messageId: string }>(list: readonly T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const one of list) map.set(one.messageId, [...(map.get(one.messageId) ?? []), one]);
  return map;
}

/** The finished answer, once: a reader is never given it word by word. */
function useFinished(messages: ChatMessage[]): string {
  const t = useT(chatWords);
  const locale = useLocale();
  const writing = useRef(new Set<string>());
  const [said, setSaid] = useState("");
  useEffect(() => {
    for (const message of messages) {
      if (message.status === "streaming") writing.current.add(message.id);
      else if (writing.current.delete(message.id)) {
        if (message.status === "stopped") setSaid(t("stopped"));
        // A failure is a notice, which says itself.
        else if (message.status === "done") {
          const found = message.compared;
          const count = found && (found.differences.length ? plural(locale, found.differences.length, ...counted.differences[locale]) : t("noDifference"));
          setSaid([`${t("cocoon")}.`, plainText(message.text), count].filter(Boolean).join(" "));
        }
      }
    }
  }, [messages, t, locale]);
  return said;
}

const NONE: never[] = [];

export function Thread({ detail, all, inSight, canEdit, before, empty }: { detail: SessionDetail; /** False: only the end is shown, under a document. */ all: boolean; inSight: string | null; canEdit: boolean; /** Over the messages: the meeting they are about. */ before?: ReactNode; empty: ReactNode }) {
  const t = useT(chatWords);
  const { messages, docs, id } = detail;
  const log = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const over = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const lastTop = useRef(0);
  const running = useRef(false);
  const [unseen, setUnseen] = useState(false);
  const said = useFinished(messages);
  const approvals = useMemo(() => byMessage(detail.approvals), [detail.approvals]);
  const changeSets = useMemo(() => new Map(detail.changeSets.map((set) => [set.id, set])), [detail.changeSets]);
  // « Undo that » names the proposal that waits again: two answers may name the same one, and the last tells it.
  const tellers = new Map(messages.map((message) => [message.changeSetId, message.id]));

  const end = messages.at(-1);
  const spoken = useStore((s) => (s.recordings[id] ?? NONE).reduce((sum, one) => sum + (s.spoken[one.id]?.length ?? 0) + one.typed.length, 0));
  running.current = end?.status === "streaming";

  const toEnd = () => {
    const el = log.current;
    if (!el) return;
    atEnd.current = true;
    el.scrollTop = el.scrollHeight;
    // A list of differences is read from its first line.
    const first = end?.compared && list.current?.lastElementChild;
    const at = document.activeElement;
    // The difference one pressed stays in sight when its document opens over the list.
    if (first && at !== first && first.contains(at)) at?.scrollIntoView({ block: "nearest" });
    else if (first) el.scrollTop += Math.min(0, first.getBoundingClientRect().top - el.getBoundingClientRect().top);
    lastTop.current = el.scrollTop;
    setUnseen(false);
  };

  // One's own words are always shown; an answer never pulls the page from what is being read.
  const mineId = [...messages].reverse().find((m) => m.role === "user")?.id;
  useLayoutEffect(toEnd, [id, mineId, all]);
  const news = `${spoken}:${end?.id}:${end?.text.length}:${end?.steps.length}:${end?.status}:${detail.approvals.length}:${detail.changeSets.length}`;
  const seenNews = useRef(news);
  useLayoutEffect(() => {
    if (seenNews.current === news) return;
    seenNews.current = news;
    if (atEnd.current) toEnd();
    else setUnseen(true);
  }, [news]);

  // From a source: the message where it was said, marked for a moment.
  const [asked, setAsked] = useState(sought);
  useEffect(() => {
    const read = () => { if (sought().length) setAsked(sought()); };
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useLayoutEffect(() => {
    const found = [...(list.current?.children ?? [])].find((one): one is HTMLElement => one instanceof HTMLElement && one.dataset.message === asked[0]);
    if (!found || !all) return;
    atEnd.current = false;
    const show = () => found.scrollIntoView({ block: "center" });
    show();
    // What was far is laid out only now: its place is right on the next frame.
    const frame = requestAnimationFrame(show);
    found.tabIndex = -1;
    found.focus({ preventScroll: true });
    found.dataset.sought = "";
    soughtSeen();
    const timer = window.setTimeout(() => setAsked([]), SOUGHT_MS);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      delete found.dataset.sought;
    };
  }, [asked, all, messages.length]);

  // The composer grows, a card opens, the window turns: still at the end if one was there.
  useEffect(() => {
    if (typeof ResizeObserver === "undefined" || !log.current || !list.current) return;
    let height = log.current.clientHeight;
    const sizes = new ResizeObserver(() => {
      const el = log.current;
      if (!el) return;
      const resized = el.clientHeight !== height;
      height = el.clientHeight;
      if (atEnd.current && (resized || running.current)) toEnd();
    });
    sizes.observe(log.current);
    sizes.observe(list.current);
    return () => sizes.disconnect();
  }, [messages.length === 0]);

  const onScroll = () => {
    const el = log.current;
    if (!el) return;
    // Only a move up leaves the end: words that come between two frames do not.
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_PX) {
      atEnd.current = true;
      if (unseen) setUnseen(false);
    } else if (el.scrollTop < lastTop.current) atEnd.current = false;
    lastTop.current = el.scrollTop;
  };

  let request: ChatMessage | undefined;
  return (
    <div className="ch-room">
      <div ref={log} className="ch-log" role="group" aria-label={t("thread")} tabIndex={0} onScroll={onScroll}>
        {(all || messages.length <= 2) && <p className="ch-ai">{t("aiLine")}</p>}
        {before && <div ref={over} className="ch-before">{before}</div>}
        {messages.length === 0 ? !before && empty : (
          <ol ref={list} className="ch-list">
            {messages.map((message, i) => {
              if (message.role === "user") request = message;
              return (
                <Message
                  key={message.id}
                  message={message}
                  request={request}
                  docs={docs}
                  inSight={inSight}
                  approvals={approvals.get(message.id) ?? NONE}
                  changeSet={message.changeSetId ? changeSets.get(message.changeSetId) : undefined}
                  tells={tellers.get(message.changeSetId) === message.id}
                  last={i === messages.length - 1}
                  canEdit={canEdit}
                />
              );
            })}
          </ol>
        )}
      </div>
      {unseen && (
        <span className="ch-newest">
          <Button
            onPress={() => {
              toEnd();
              log.current?.focus({ preventScroll: true });
            }}
          >
            {t("newAnswer")}
          </Button>
        </span>
      )}
      <div className="ch-read" aria-live="polite" aria-atomic="true">{said}</div>
    </div>
  );
}
