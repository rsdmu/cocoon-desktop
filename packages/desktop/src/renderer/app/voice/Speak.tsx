import { useEffect, useRef, type RefObject } from "react";
import { IconButton } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { voiceWords } from "../../i18n/voice.js";
import "./Voice.css";

const BARS = 16;

/** The last second and a half of sound, the newest at the right. What moves it is the voice, so it is never still by chance. */
export function Level({ level }: { level: RefObject<number> }) {
  const bars = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const seen = Array.from({ length: BARS }, () => 0);
    const draw = () => {
      seen.push(level.current ?? 0);
      seen.shift();
      [...(bars.current?.children ?? [])].forEach((bar, i) => (bar as HTMLElement).style.setProperty("--vo-loud", String(seen[i])));
    };
    const timer = setInterval(draw, 100);
    return () => clearInterval(timer);
  }, [level]);
  return <span ref={bars} className="vo-level" aria-hidden="true">{Array.from({ length: BARS }, (_, i) => <i key={i} />)}</span>;
}

interface SpeakProps {
  state: "off" | "opening" | "on" | "ending";
  level: RefObject<number>;
  onStart: () => void;
  onStop: () => void;
}

/** The microphone beside « Send ». While it is open, it is always seen, and the same place closes it. */
export function Speak({ state, level, onStart, onStop }: SpeakProps) {
  const t = useT(voiceWords);
  const on = state === "on";
  return (
    <span className="vo-speak">
      {on ? <Level level={level} /> : null}
      <IconButton
        icon={on ? "halt" : "mic"} label={t(on ? "stop" : state === "ending" ? "ending" : "speak")}
        busy={state === "opening" || state === "ending"} onPress={on ? onStop : onStart} data-testid="composer-speak"
      />
    </span>
  );
}
