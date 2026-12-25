import type { T } from "@cocoon/kit";
import type { SheetWord } from "../../../i18n/sheet-editor.js";
import type { Proposal } from "./pending.js";
import "./Proposals.css";

/** Under the active cell: why it would change. The yes or no is at the foot of the page. */
export function ProposalUnder({ t, proposal }: { t: T<SheetWord>; proposal: Proposal }) {
  return <p className="csh-ask" role="note" aria-label={t("proposal")}>{proposal.change.reason}</p>;
}
