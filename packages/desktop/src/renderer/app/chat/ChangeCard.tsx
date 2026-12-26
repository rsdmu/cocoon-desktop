import type { Change, ChangeSet } from "@cocoon/shared";
import { Button } from "@cocoon/kit";
import { plural, useT } from "../../i18n/index.js";
import { chatWords, counted } from "../../i18n/chat.js";
import { useLocale, useMe } from "../../client/store.js";
import { tell } from "../areas.js";
import { placeOf } from "../canvas/work.js";

function a1(row: number, col: number): string {
  let letters = "";
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return `${letters}${row + 1}`;
}

/** Where a change stands in the work, so that « Review » goes to it. */
export function placeOfChange(docId: string, change: Change | undefined): Parameters<typeof tell<"reveal">>[1] {
  const op = change?.op;
  if (!op) return { docId };
  if (op.op === "set_cells" && op.cells.length) {
    const rows = op.cells.map((c) => c.row);
    const cols = op.cells.map((c) => c.col);
    const from = a1(Math.min(...rows), Math.min(...cols));
    const to = a1(Math.max(...rows), Math.max(...cols));
    return { docId, range: { sheetId: op.sheetId, a1: from === to ? from : `${from}:${to}` } };
  }
  if (op.op === "set_table_cells" || op.op === "set_fields") return { docId, ...placeOf(op) };
  if ("blockId" in op) return { docId, blockId: op.blockId };
  if ("slideId" in op) return { docId, slideId: op.slideId };
  if (op.op === "insert_block") return { docId, blockId: op.afterId ?? undefined };
  if (op.op === "insert_slide") return { docId, slideId: op.afterId ?? undefined };
  return { docId };
}

/** One line about the work, and its one act. */
function WorkLine({ children, act, onPress }: { children: string; act?: string; onPress: () => void }) {
  return (
    <div className="ch-work">
      <p role="status">{children}</p>
      {act && <Button onPress={onPress}>{act}</Button>}
    </div>
  );
}

const show = (place: Parameters<typeof tell<"reveal">>[1]) => {
  tell("reveal", { ...place, asked: true });
};

/** What is left of the proposals of one answer: a change that a later answer took in is told there, not here. */
export const ownChanges = (set: ChangeSet): Change[] => set.changes.filter((change) => change.status !== "replaced");

/** The proposals of one answer. Drawn only when their document is not in sight. */
export function ChangeCard({ changeSet, name }: { changeSet: ChangeSet; name: string }) {
  const t = useT(chatWords);
  const locale = useLocale();
  const changes = ownChanges(changeSet);
  const count = (status: Change["status"]) => changes.filter((change) => change.status === status).length;
  const waiting = changes.find((change) => change.status === "pending");
  const settled = (["accepted", "rejected", "stale"] as const)
    .filter((status) => count(status))
    .map((status) => plural(locale, count(status), ...counted[status][locale]));
  const parts = [...(waiting || !settled.length ? [plural(locale, changes.length, ...counted.changes[locale])] : []), ...settled, name];
  return (
    <WorkLine act={waiting ? t("review") : t("open")} onPress={() => show(placeOfChange(changeSet.docId, waiting ?? changes[0]))}>
      {parts.join(" · ")}
    </WorkLine>
  );
}

/** A document an answer made, when it is not the one in sight. */
export function DocCard({ docId, name }: { docId: string; name: string }) {
  const t = useT(chatWords);
  const given = useMe().scope.docId;
  // A phone given one document cannot open another: it is told where this one is.
  const away = given !== null && given !== docId;
  return <WorkLine act={away ? undefined : t("open")} onPress={() => show({ docId })}>{away ? t("docMadeThere") : name}</WorkLine>;
}
