import { useState } from "react";
import { Button } from "@cocoon/kit";
import type { T } from "@cocoon/kit";
import type { SheetWord } from "../../../i18n/sheet-editor.js";
import type { Proposal } from "./pending.js";
import "./Proposals.css";

interface ProposalUnderProps { t: T<SheetWord>; readOnly: boolean; proposal: Proposal; onSettle: (proposal: Proposal, accept: boolean) => Promise<unknown> }

/** Under the active cell: why, and the yes or no. */
export function ProposalUnder({ t, proposal, readOnly, onSettle }: ProposalUnderProps) {
  const [busy, setBusy] = useState<"accept" | "reject" | null>(null);
  const settle = (accept: boolean) => {
    if (busy) return;
    setBusy(accept ? "accept" : "reject");
    onSettle(proposal, accept).catch(() => undefined).finally(() => setBusy(null));
  };
  return (
    <div className="csh-ask" role="group" aria-label={t("proposal")}>
      <p>{proposal.change.reason || t("proposal")}</p>
      {!readOnly && (
        <div className="csh-ask-acts">
          <Button kind="plain" icon="reject" busy={busy === "reject"} onPress={() => settle(false)}>{t("rejectChange")}</Button>
          <Button kind="quiet" icon="accept" busy={busy === "accept"} onPress={() => settle(true)}>{t("acceptChange")}</Button>
        </div>
      )}
    </div>
  );
}
