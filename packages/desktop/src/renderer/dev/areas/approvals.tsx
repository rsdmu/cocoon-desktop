import type { Approval } from "@cocoon/shared";
import { Toasts } from "@cocoon/kit";
import { useSettings } from "../../client/store.js";
import { ApprovalCard } from "../../app/approvals/Approval.js";
import { sampleSession } from "../samples/chat.js";

const STATUSES: Approval["status"][] = ["pending", "approved", "done", "denied", "expired", "failed"];
const ACTS: Approval["actionType"][] = ["upload_file", "share_file", "delete_file", "browser_submit"];

/** Each state of an approval, then each act. */
export default function ApprovalsArea() {
  const { locale } = useSettings();
  const one = sampleSession("approval", "approvals", locale).approvals[2];
  return (
    <main style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(340px, 100%), 1fr))", alignItems: "start", gap: "var(--ct-space-4)", padding: "var(--ct-space-5)" }}>
      {STATUSES.map((status) => <ApprovalCard key={status} approval={{ ...one, status }} />)}
      {ACTS.map((actionType) => <ApprovalCard key={actionType} approval={{ ...one, actionType, expiresAt: "2099-01-01T00:00:00Z" }} />)}
      <Toasts />
    </main>
  );
}
