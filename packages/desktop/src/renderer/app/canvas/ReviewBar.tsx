import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CanvasDoc, Change, ChangeSet } from "@cocoon/shared";
import { actions } from "../../client/store.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useT } from "../../i18n/index.js";
import { Button, IconButton, toast } from "@cocoon/kit";
import { tell } from "../areas.js";
import { answerCommands } from "../shell/commands.js";
import { placeOf, waitingIn } from "./work.js";
import "./ReviewBar.css";

type Verb = "accept" | "reject";

const countOf = (set: ChangeSet, ids: string[], status: Change["status"]): number =>
  set.changes.filter((change) => ids.includes(change.id) && change.status === status).length;

async function undoSteps(docId: string, steps: number): Promise<void> {
  try {
    for (let n = 0; n < steps; n += 1) await actions.undo(docId);
  } catch {
    // The store said why.
  }
}

/** While proposals wait on this document: where they are, the one shown, and all of them at once. */
export function ReviewBar({ doc, sets, place }: { doc: CanvasDoc; sets: ChangeSet[]; /** Where it is drawn. */ place: HTMLElement | null }) {
  const t = useT(canvasWords);
  const waiting = useMemo(() => waitingIn(sets), [sets]);
  const [at, setAt] = useState(0);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState<Verb | null>(null);
  const running = useRef(false);
  const total = waiting.length;
  const index = Math.min(at, Math.max(0, total - 1));
  const current = waiting[index];

  const show = useCallback(
    (to: number) => {
      const next = waiting[to];
      if (!next) return;
      setAt(to);
      tell("reveal", { docId: doc.id, ...placeOf(next.change.op) });
    },
    [waiting, doc.id],
  );
  const step = (by: number) => {
    const to = (index + by + total) % total;
    const { change } = waiting[to];
    setSaid(t("changeRead", { action: change.reason ?? "", before: change.before || t("nothing"), after: change.after || t("nothing") }).trim());
    show(to);
  };

  const tellStale = useCallback(
    (n: number) => {
      if (n > 0) toast({ text: n === 1 ? t("staleOne") : t("staleMany", { n }), tone: "warning" });
    },
    [t],
  );

  const settle = useCallback(
    async (verb: Verb): Promise<void> => {
      if (!current || running.current) return;
      running.current = true;
      setBusy(verb);
      const rest = total - 1;
      try {
        const { changeSet } = await actions.settle(doc.id, current.set.id, { [verb]: [current.change.id] });
        tellStale(countOf(changeSet, [current.change.id], "stale"));
        const left = rest === 0 ? t("leftNone") : rest === 1 ? t("leftOne") : t("leftMany", { n: rest });
        setSaid(`${t(verb === "accept" ? "accepted" : "rejected")} ${left}`);
        // The next one takes the same place in the list; it is shown where it stands.
        const next = waiting[index + 1] ?? waiting[index - 1];
        if (next) tell("reveal", { docId: doc.id, ...placeOf(next.change.op) });
      } catch {
        // The store said why; the proposal still waits.
      } finally {
        running.current = false;
        setBusy(null);
      }
    },
    [current, doc.id, index, t, tellStale, total, waiting],
  );

  const settleAll = async (verb: Verb): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(verb);
    try {
      let stale = 0;
      // Each set accepted is one step of undo.
      let steps = 0;
      for (const set of new Set(waiting.map((one) => one.set))) {
        const ids = waitingIn([set]).map((one) => one.change.id);
        const { changeSet } = await actions.settle(doc.id, set.id, { [verb]: "all" });
        stale += countOf(changeSet, ids, "stale");
        if (countOf(changeSet, ids, "accepted") > 0) steps += 1;
      }
      if (verb === "reject") toast({ text: t("rejectedMany") });
      else if (steps > 0) toast({ text: t("acceptedMany"), tone: "success", act: { label: t("undo"), onPress: () => void undoSteps(doc.id, steps) }, stay: false });
      tellStale(stale);
    } catch {
      // The store said why; what was not settled still waits.
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  useEffect(
    () =>
      answerCommands((command) => {
        if (!current || (command !== "acceptChange" && command !== "rejectChange")) return false;
        void settle(command === "acceptChange" ? "accept" : "reject");
        return true;
      }),
    [current, settle],
  );

  const one = total === 1;
  return (
    <>
      <p className="unseen" role="status">{said}</p>
      {current && place && createPortal(
        <div className="cv-review" role="toolbar" aria-label={t("review")} data-testid="cv-review">
          {!one && (
            <>
              <span className="cv-review-at">
                <IconButton icon="chevron-up" label={t("previous")} onPress={() => step(-1)} />
                <span className="cv-review-count">
                  <span aria-hidden="true">{`${index + 1} / ${total}`}</span>
                  <span className="unseen">{t("reviewAt", { n: index + 1, total })}</span>
                </span>
                <IconButton icon="chevron-down" label={t("next")} onPress={() => step(1)} />
              </span>
              <Button kind="plain" onPress={() => void settleAll("reject")}>{t("rejectAll")}</Button>
              <Button kind="plain" onPress={() => void settleAll("accept")}>{t("acceptAll")}</Button>
            </>
          )}
          <Button kind="plain" busy={busy === "reject"} onPress={() => void (one ? settleAll("reject") : settle("reject"))}>{t("reject")}</Button>
          <Button kind="solid" busy={busy === "accept"} onPress={() => void (one ? settleAll("accept") : settle("accept"))}>{t("accept")}</Button>
        </div>,
        place,
      )}
    </>
  );
}
