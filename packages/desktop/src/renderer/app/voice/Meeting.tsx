import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Recording, Spoken } from "@cocoon/shared";
import { Button, Dialog, Field, Pixels, isComposing, toast, type MenuItem } from "@cocoon/kit";
import { toastError } from "../../client/say.js";
import { actions, client, useLocale, useMe, useSession, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { clock, howMany, voiceWords } from "../../i18n/voice.js";
import { hear } from "../areas.js";
import { FOUND_MS, showFound } from "../chat/found.js";
import { Send } from "../chat/composer/Foot.js";
import { end, finishPaused, finishWithout, goOnWith, meetingLevel, useLive, useUnsent } from "./recorder.js";
import { Level } from "./Speak.js";
import "./Meeting.css";

const NONE: Spoken[] = [];
const isOpen = (meeting: Recording) => meeting.state === "recording" || meeting.state === "paused";

/** One press at a time, and its failure said. */
function useOnce(): [boolean, (act: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false);
  return [busy, (act) => {
    if (busy) return;
    setBusy(true);
    act().catch(toastError).finally(() => setBusy(false));
  }];
}

/** At the head of the page: how loud, how long, and the way to its end. */
export function MeetingActs({ meeting }: { meeting: Recording }) {
  const t = useT(voiceWords);
  const live = useLive();
  const [busy, once] = useOnce();
  const here = live?.id === meeting.id ? live : null;
  const waits = useUnsent(meeting.id) > 0;
  const time = clock(here ? here.seconds : meeting.seconds);
  return (
    <div className="mt-acts">
      {here && !here.ending && <Level level={meetingLevel as RefObject<number>} />}
      <span className="mt-clock" role="timer" aria-label={here ? t("recording", { time }) : undefined}>{time}</span>
      {meeting.state === "paused" && !live && <Button busy={busy} onPress={() => once(() => goOnWith(meeting))}>{t("goOn")}</Button>}
      {isOpen(meeting) && (here || waits || meeting.state === "paused") && (
        <Button kind="solid" busy={busy || here?.ending} onPress={() => once(() => (here ? end("finish") : finishPaused(meeting.id)))}>{t("finish")}</Button>
      )}
    </div>
  );
}

/** What « More » adds for a meeting. */
export function useMeetingItems(meeting: Recording | null | undefined): { items: MenuItem[]; asked: ReactNode } {
  const t = useT(voiceWords);
  const live = useLive();
  const [asking, setAsking] = useState(false);
  const [busy, once] = useOnce();
  if (!meeting) return { items: [], asked: null };
  const items: MenuItem[] = [];
  if (live?.id === meeting.id && !live.ending) items.push({ id: "pause", label: t("pause"), icon: "halt", onPress: () => void end("pause") });
  if ((meeting.state === "ready" || meeting.state === "failed") && meeting.bytes > 0) items.push({ id: "sound", label: t("deleteSound"), icon: "mic", danger: true, onPress: () => setAsking(true) });
  const asked = (
    <Dialog
      open={asking} onClose={() => setAsking(false)} title={t("deleteSoundTitle")} size="s"
      acts={
        <>
          <Button kind="plain" onPress={() => setAsking(false)}>{t("keep")}</Button>
          <Button
            kind="danger" busy={busy} hold={{ how: t("deleteHold"), again: t("deleteAgain") }}
            onPress={() => once(() => client().deleteSound(meeting.id).then(() => setAsking(false)))}
          >
            {t("deleteSound")}
          </Button>
        </>
      }
    >
      <p>{t("deleteSoundLine")}</p>
    </Dialog>
  );
  return { items, asked };
}

/** Who a voice is. It asks for the first one without a name; a press on a name in the lines asks for that one. */
function Naming({ meeting, asked, onDone }: { meeting: Recording; asked: number | null; onDone: () => void }) {
  const t = useT(voiceWords);
  const locale = useLocale();
  const [busy, once] = useOnce();
  const first = Array.from({ length: meeting.speakers }, (_, i) => i + 1).find((n) => !meeting.names[n]) ?? null;
  const n = asked ?? first;
  const [typed, setTyped] = useState<{ n: number | null; name: string }>({ n: null, name: "" });
  if (n === null) return null;
  const value = typed.n === n ? typed.name : meeting.names[n] ?? "";
  const name = () => {
    const words = value.trim();
    // An empty field takes a name back; where there was none, there is nothing to do.
    if (!words && !meeting.names[n]) return;
    once(() => client().patchRecording(meeting.id, { names: { [n]: words } }).then(onDone));
  };
  return (
    <div className="mt-who">
      <p>{asked === null && `${howMany(locale, meeting.speakers)} `}{t("who", { n })}</p>
      <Field key={n} bare label={t("nameThis", { name: t("speaker", { n }) })} value={value} autoFocus={asked !== null} onChange={(words) => setTyped({ n, name: words })} onEnter={name} data-testid="meeting-name" />
      <Button kind="solid" busy={busy} onPress={name}>{t("name")}</Button>
    </div>
  );
}

/** The second pressed in the notes: the line said then is shown, or its words where the meeting is not in sight. */
function useMoments(meeting: Recording): RefObject<HTMLOListElement | null> {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    let over = () => undefined as void;
    let timer = 0;
    const off = hear("citation", ({ citation: { sourcePath, at, excerpt } }) => {
      if (at === undefined || sourcePath !== meeting.id) return;
      window.clearTimeout(timer);
      over();
      const found = [...(list.current?.children ?? [])].find((one): one is HTMLElement => one instanceof HTMLElement && Number(one.dataset.at) === at && !one.dataset.mine);
      if (!found?.offsetParent) return void toast({ text: excerpt });
      over = showFound(found);
      timer = window.setTimeout(over, FOUND_MS);
    });
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, [meeting.id]);
  return list;
}

/** Offered until it is asked: then the answer has its own « Try again ». */
function WriteNotes({ meeting }: { meeting: Recording }) {
  const t = useT(voiceWords);
  const { kind, scope } = useMe();
  const messages = useSession(meeting.sessionId)?.messages;
  const [busy, once] = useOnce();
  if (!messages || !scope.canEdit || (kind !== "desktop" && kind !== "browser") || messages.some((one) => one.recordingId === meeting.id)) return null;
  // The store says in a toast why it failed.
  const ask = () => actions.send(meeting.sessionId, { text: t("notesAsked"), recordingId: meeting.id }).catch(() => undefined);
  return <Button busy={busy} onPress={() => once(ask)}>{t("notes")}</Button>;
}

/** What was said, and what one typed meanwhile, in the order of time. */
export function Meeting({ meeting }: { meeting: Recording }) {
  const t = useT(voiceWords);
  const spoken = useStore((s) => s.spoken[meeting.id]) ?? NONE;
  const live = useLive();
  const [asked, setAsked] = useState<number | null>(null);
  const list = useMoments(meeting);
  const lines = useMemo(() => [
    ...spoken.map((one, i) => ({ key: `s${i}`, at: one.from, text: one.text, speaker: one.speaker, mine: false })),
    ...meeting.typed.map((one, i) => ({ key: `t${i}`, at: one.at, text: one.text, speaker: undefined, mine: true })),
  ].sort((a, b) => a.at - b.at), [spoken, meeting.typed]);
  const told = meeting.speakers > 0;
  const here = live?.id === meeting.id;
  const unsent = useUnsent(meeting.id);
  const why = meeting.reason === "space" ? t("space") : meeting.reason === "engine" ? t("engine") : meeting.reason === "microphone" ? t("meetingLost") : t("paused");
  return (
    <section className="mt" data-told={told || undefined} aria-label={t("lines")}>
      {meeting.state === "ready" && told && <Naming meeting={meeting} asked={asked} onDone={() => setAsked(null)} />}
      {lines.length > 0 && (
        <ol ref={list} className="mt-lines">
          {lines.map(({ key, at, text, speaker, mine }) => (
            <li key={key} data-at={at} data-mine={mine || undefined}>
              <time>{clock(at)}</time>
              {told && (
                <span className="mt-speaker">
                  {speaker !== undefined && (
                    <button type="button" aria-label={t("nameThis", { name: meeting.names[speaker] ?? t("speaker", { n: speaker }) })} onClick={() => setAsked(speaker)}>
                      {meeting.names[speaker] ?? t("speaker", { n: speaker })}
                    </button>
                  )}
                </span>
              )}
              <p>{text}</p>
            </li>
          ))}
        </ol>
      )}
      <div className="mt-state" role="status">
        {here && !live.ending && lines.length === 0 && <p>{t("tellOthers")}</p>}
        {meeting.state === "paused" && !here && <p>{why}</p>}
        {isOpen(meeting) && !here && unsent > 0 && <p>{t("unsent", { time: clock(Math.ceil(unsent)) })}</p>}
        {meeting.state === "reading" && <p><Pixels />{t("reading")}</p>}
        {meeting.state === "failed" && <p>{why}</p>}
        {meeting.state === "ready" && lines.length === 0 && <p>{t("silent")}</p>}
      </div>
      {(meeting.state === "ready" || meeting.state === "failed") && spoken.length > 0 && <WriteNotes meeting={meeting} />}
      {isOpen(meeting) && !here && unsent > 0 && <Button kind="plain" onPress={() => void finishWithout(meeting.id)}>{t("finishWithout")}</Button>}
      {meeting.state === "failed" && <Button onPress={() => void finishPaused(meeting.id)}>{t("tryAgain")}</Button>}
    </section>
  );
}

/** While one records, the line below keeps a note at this very second. Nothing is asked of the assistant, which is put away. */
export function NoteLine({ meeting }: { meeting: Recording }) {
  const t = useT(voiceWords);
  const [text, setText] = useState("");
  const [busy, once] = useOnce();
  const [told, setTold] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const keep = () => {
    const words = text.trim();
    if (!words || busy) return;
    once(() => client().typeInRecording(meeting.id, words).then(() => {
      setText("");
      setTold(t("noteKept"));
      field.current?.focus();
    }));
  };
  return (
    <form
      className="ch-composer" data-place="alone" aria-label={t("writeNote")}
      onSubmit={(event) => {
        event.preventDefault();
        keep();
      }}
    >
      <div className="ch-write">
        <textarea
          ref={field} rows={1} value={text} readOnly={busy} placeholder={t("writeNote")} aria-label={t("writeNote")} data-testid="meeting-note"
          onChange={(event) => {
            setText(event.target.value);
            setTold("");
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || isComposing(event.nativeEvent)) return;
            event.preventDefault();
            keep();
          }}
        />
        <Send running={false} still={busy} stopping={false} ready={Boolean(text.trim()) && !busy} onStop={() => undefined} sendKeys="Enter" name={t("keepNote")} />
      </div>
      <span className="ch-said" role="status">{told}</span>
    </form>
  );
}
