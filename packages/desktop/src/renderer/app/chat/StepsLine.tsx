import { useEffect, useId, useRef, useState } from "react";
import type { ChatMessage, RunStep } from "@cocoon/shared";
import { Icon, Pixels, Steps } from "@cocoon/kit";
import { useSay, useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";

/** All that was done for an answer, in order. */
export function StepsList({ steps }: { steps: RunStep[] }) {
  const t = useT(chatWords);
  const say = useSay();
  return (
    <div className="ch-steps-all">
      <Steps label={t("stepsDone")} items={steps.map((step) => ({ id: step.id, label: say(step.label), detail: step.detail, status: step.status }))} />
    </div>
  );
}

/** From here on the time that passed is shown: it is alive. */
const SHOWN_S = 5;
/** From here on one is told that it can last, and that nothing has to wait for it. */
const LONG_S = 15;

/** When this try began. An answer asked again keeps its first date: its first step tells, or the moment one saw it begin again. */
export function useSince({ createdAt, status, steps }: ChatMessage): string {
  const seen = useRef({ status, since: createdAt });
  if (seen.current.status !== status) {
    seen.current = { status, since: status === "streaming" ? new Date().toISOString() : seen.current.since };
  }
  return steps[0]?.startedAt ?? seen.current.since;
}

/** Seconds, counted by the clock and not by the ticks: a window that slept is right again at once. */
function useWaited(since: string, working: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!working) return;
    const look = () => setSeconds(Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 1000)));
    look();
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, [since, working]);
  return seconds;
}

const clock = (seconds: number): string => (seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, "0")} s`);

/** What happens now, while it happens; afterwards, only that a step did not work. It opens into all of them. */
export function StepsLine({ steps, working, since }: { steps: RunStep[]; working: boolean; since: string }) {
  const t = useT(chatWords);
  const say = useSay();
  const id = useId();
  const [open, setOpen] = useState(false);
  const seconds = useWaited(since, working);
  // Read out each second it would cover everything else.
  const time = working && seconds >= SHOWN_S && <span className="ch-steps-time" aria-hidden="true">{clock(seconds)}</span>;
  const long = working && seconds >= LONG_S && <p className="ch-steps-long" role="status">{t("long")}</p>;

  const now = [...steps].reverse().find((step) => step.status === "running" || step.status === "waiting") ?? steps.at(-1);
  if (!now) return <div className="ch-steps"><p className="ch-steps-line"><Pixels /><span className="ch-steps-now">{t("working")}</span>{time}</p>{long}</div>;
  return (
    <div className="ch-steps">
      <button type="button" className="ch-steps-line" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        {working ? <Pixels /> : <Icon name="warning" />}
        <span className="ch-steps-now">{working ? say(now.label) : t("stepsFailed")}</span>
        {time}
      </button>
      {long}
      {open && <div id={id}><StepsList steps={steps} /></div>}
    </div>
  );
}
