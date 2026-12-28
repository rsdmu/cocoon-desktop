import type { RefObject } from "react";
import { useT } from "../../i18n/index.js";
import { clock, voiceWords } from "../../i18n/voice.js";
import { hrefOf } from "../areas.js";
import { meetingLevel, useLive } from "./recorder.js";
import { Level } from "./Speak.js";
import "./Meeting.css";

/** On any other page: it still records, and the way back to it. */
export function RecordingElsewhere({ sessionId }: { sessionId: string | null }) {
  const t = useT(voiceWords);
  const live = useLive();
  if (!live || live.sessionId === sessionId) return null;
  return (
    <a className="mt-elsewhere" href={hrefOf({ page: "session", sessionId: live.sessionId })} aria-label={`${t("recording", { time: clock(live.seconds) })}. ${t("back")}`}>
      <Level level={meetingLevel as RefObject<number>} />
      <span className="mt-clock">{clock(live.seconds)}</span>
      {t("back")}
    </a>
  );
}
