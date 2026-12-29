import { useId, useState, type KeyboardEvent } from "react";
import { MOST_ATTACHMENTS } from "@cocoon/shared";
import { composerWords } from "../../i18n/composer.js";
import { voiceWords } from "../../i18n/voice.js";
import { useLocale } from "../../client/store.js";
import { dayOf, number, useSay, useT } from "../../i18n/index.js";
import { matchKeys, useCoarse, type MenuItem, isComposing } from "@cocoon/kit";
import { go, hrefOf, type ChatPlace } from "../areas.js";
import { ConnectorPicker } from "../connectors/Connectors.js";
import { Chips } from "./composer/Chips.js";
import { changeDraft, draftKey, goOnIn, useDraft } from "./composer/drafts.js";
import { Add, Send } from "./composer/Foot.js";
import { optionId, Suggest } from "./composer/Suggest.js";
import { useAround } from "./composer/useAround.js";
import { useAttach } from "./composer/useAttach.js";
import { isByHand, useField } from "./composer/useField.js";
import { useLists } from "./composer/useLists.js";
import { useSend } from "./composer/useSend.js";
import { isCounted, LIMIT, whyNot } from "./composer/why.js";
import { warm } from "./composer/warm.js";
import { useSpeak } from "./composer/useSpeak.js";
import { startMeeting } from "../voice/recorder.js";
import { Speak } from "../voice/Speak.js";
import { VoiceSetup } from "../voice/VoiceSetup.js";
import "./Composer.css";

interface ComposerProps {
  /** Null: it makes the conversation with the first message. */
  sessionId: string | null;
  place: ChatPlace;
  onSent?: (sessionId: string) => void;
  /** On home: what one begins with, first in « Add », how it begins, last, and whether one of them is on its way. */
  begin?: { items: MenuItem[]; last: MenuItem[]; busy: boolean };
}

/** Where one asks in words. The draft belongs to its conversation; the parts are in `composer/`. */
export function Composer({ sessionId, place, onSent, begin }: ComposerProps) {
  const t = useT(composerWords);
  const voice = useT(voiceWords);
  const say = useSay();
  const locale = useLocale();
  const id = useId();
  const key = draftKey(sessionId);
  const draft = useDraft(key);
  const around = useAround(sessionId, draft);
  const words = useField(key);
  const coarse = useCoarse();
  /** One tried to send what could not be sent. */
  const [asked, setAsked] = useState(false);
  const [told, setTold] = useState("");

  const { sending, stopping, refusal, setRefusal, send, stop } = useSend(sessionId, (sent) => {
    setTold(t("sent"));
    if (!sessionId) goOnIn(sent);
    if (onSent) onSent(sent);
    else if (!sessionId) go({ page: "session", sessionId: sent });
  });
  const files = useAttach({ key, still: sending, tell: setTold, focus: words.focus });
  const lists = useLists({ key, around, words, still: sending, add: files.add, pick: files.pick });

  const speak = useSpeak({ key, words, tell: setTold, onTrouble: setRefusal });

  const { command, selection, answer, sendKeys } = around;
  /** On home: a meeting is one more thing one begins, in a conversation of its own. */
  const meeting: MenuItem[] = !speak.has || !speak.meetings ? [] : [{
    id: "meeting", icon: "mic", label: voice("meeting"),
    onPress: () => {
      if (!speak.ready) return speak.want();
      void startMeeting(voice("meetingName", { day: dayOf(locale, new Date().toISOString()) }), !draft.noMemory).then((made) => made && go({ page: "session", sessionId: made.sessionId }));
    },
  }];
  const why = whyNot(draft, around);
  const shown = why && (asked || why.early) ? why : null;
  const long = draft.text.length > LIMIT;
  const ids = { list: `${id}list`, why: `${id}why`, refusal: `${id}refusal` };

  const submit = () => {
    if (sending) return;
    // One reads what was written before it leaves.
    if (speak.live) return speak.stop();
    words.focus();
    lists.close();
    setAsked(Boolean(why));
    if (!why) void send(selection);
  };
  const dropCommand = () => {
    changeDraft(key, () => ({ command: null }));
    words.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While an accent or a word is being composed, every key belongs to it.
    if (isComposing(event.nativeEvent)) return;
    if (speak.live) {
      if (event.key !== "Escape" && event.key !== "Enter") return;
      if (event.key === "Escape") speak.leave();
      else speak.stop();
    } else if (!lists.onKey(event)) {
      if (event.key === "Backspace" && command && !sending && event.currentTarget.selectionEnd === 0) return dropCommand();
      // The Enter of a phone breaks the line: its button sends.
      if (!matchKeys(event, sendKeys) || (coarse && sendKeys === "Enter")) return;
      if (!event.repeat) submit();
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <form
      className="ch-composer" data-place={place} data-over={files.over || undefined}
      aria-label={t("label")} aria-busy={sending || undefined}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      {...files.drop}
    >
      {refusal && <p className="ch-refusal" role="alert" id={ids.refusal}>{say(refusal)}</p>}
      <Chips
        command={command} selection={selection} items={draft.items} still={sending}
        noMemory={sessionId ? place === "foot" && around.noMemory : Boolean(draft.noMemory)}
        onMemory={sessionId ? undefined : () => {
          changeDraft(key, () => ({ noMemory: undefined, madeSession: null }));
          words.focus();
        }}
        onDropCommand={dropCommand}
        onDropSelection={() => {
          around.dropSelection();
          words.focus();
        }}
        onRemove={files.remove} onRetry={files.retry} onRemoveAll={files.removeAll}
      />
      {speak.setup && <VoiceSetup onClose={speak.closeSetup} />}
      <div className="ch-write">
        <Add begin={begin && [...begin.items, ...meeting]} last={begin?.last} busy={begin?.busy} nativePicker={around.nativePicker} onPick={(kind) => void files.pick(kind)} onFiles={files.addFiles} onSign={lists.onSign} />
        <textarea
          ref={words.field} rows={1} value={draft.text} readOnly={sending || speak.live} data-spoken={speak.live || undefined} data-testid="composer-input"
          placeholder={t(command ? "placeholderCommand" : begin ? "placeholderHome" : "placeholder")}
          aria-label={t("label")} aria-autocomplete="list" aria-invalid={long || undefined}
          aria-controls={lists.open ? ids.list : undefined}
          aria-activedescendant={lists.open && lists.active ? optionId(ids.list, lists.active) : undefined}
          aria-describedby={[refusal && ids.refusal, shown && ids.why].filter(Boolean).join(" ") || undefined}
          enterKeyHint={coarse ? "enter" : "send"}
          onChange={({ target: { value, selectionEnd }, nativeEvent }) => {
            if (speak.live) return changeDraft(key, () => ({ text: value }), true);
            setAsked(false);
            setRefusal(null);
            if (value) warm();
            changeDraft(key, () => ({ text: value }), isByHand(nativeEvent));
            lists.follow(value, selectionEnd, value.length > draft.text.length);
          }}
          onSelect={({ currentTarget: { value, selectionEnd } }) => lists.open && lists.follow(value, selectionEnd, false)}
          onKeyDown={onKeyDown} onBlur={() => lists.close()} onPaste={files.onPaste}
        />
        {speak.has && !sending && <Speak state={speak.state} level={speak.level} onStart={speak.start} onStop={speak.stop} />}
        <Send
          running={Boolean(answer)} still={sending} stopping={stopping} ready={!why && !sending && !speak.live}
          onStop={() => {
            if (answer) void stop(answer.id);
            words.focus();
          }}
          sendKeys={sendKeys} whyId={shown ? ids.why : undefined}
        />
      </div>
      {shown && (
        <p className="ch-why" id={ids.why} role={asked ? "alert" : undefined}>
          {t(shown.key === "whyModel" && !around.pages ? "whyModelThere" : shown.key, { n: number(locale, shown.n ?? 0), limit: MOST_ATTACHMENTS })}{" "}
          {shown.key === "whyModel" && around.pages && <a href={hrefOf({ page: "settings", section: "model" })}>{t("whyModelAct")}</a>}
        </p>
      )}
      {/* « Too long by 10 » already says it. */}
      {isCounted(draft.text.length) && shown?.key !== "whyLong" && <p className="ch-count" data-over={long || undefined}>{t("count", { n: number(locale, draft.text.length), limit: number(locale, LIMIT) })}</p>}
      {files.over && <div className="ch-drop" aria-hidden="true">{t("drop")}</div>}
      <span className="ch-said" role="status">{lists.said || told}</span>
      <Suggest
        id={ids.list} open={lists.open} label={lists.label} anchor={lists.anchor} groups={lists.groups} active={lists.active}
        empty={lists.empty} onActive={lists.setActive} onChoose={lists.choose} onClose={() => lists.close(true)}
      />
      {lists.picker && <ConnectorPicker connectorId={lists.picker} onPick={files.add} onClose={lists.closePicker} />}
    </form>
  );
}
