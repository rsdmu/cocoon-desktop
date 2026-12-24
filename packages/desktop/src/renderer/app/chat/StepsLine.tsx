import { useId, useState } from "react";
import type { RunStep } from "@cocoon/shared";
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

/** What happens now, while it happens; afterwards, only that a step did not work. It opens into all of them. */
export function StepsLine({ steps, working }: { steps: RunStep[]; working: boolean }) {
  const t = useT(chatWords);
  const say = useSay();
  const id = useId();
  const [open, setOpen] = useState(false);

  const now = [...steps].reverse().find((step) => step.status === "running" || step.status === "waiting") ?? steps.at(-1);
  if (!now) return <p className="ch-steps-line"><Pixels /><span className="ch-steps-now">{t("working")}</span></p>;
  return (
    <div className="ch-steps">
      <button type="button" className="ch-steps-line" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        {working ? <Pixels /> : <Icon name="warning" />}
        <span className="ch-steps-now">{working ? say(now.label) : t("stepsFailed")}</span>
      </button>
      {open && <div id={id}><StepsList steps={steps} /></div>}
    </div>
  );
}
