import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CanvasDoc, Change, ChangeSet } from "@cocoon/shared";
import { actions } from "../../client/store.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useT } from "../../i18n/index.js";
import { Button, IconButton, toast } from "@cocoon/kit";
import { choose, chosenNow, useChosen } from "./chosen.js";
import { answerCommands } from "../shell/commands.js";
import { toastUndoable } from "./undoable.js";
import { ReadFrom } from "./ReadFrom.js";
import { bring, useRest, useSight } from "./sight.js";
import { waitingIn, wordsOfChange, type Waiting } from "./work.js";
import "./ReviewBar.css";

type Verb = "accept" | "reject";

const countOf = (set: ChangeSet, ids: string[], status: Change["status"]): number =>
  set.changes.filter((change) => ids.includes(change.id) && change.status === status).length;

/** Someone who writes in the document is not taken elsewhere in it. */
const writing = (): boolean => {
  const at = document.activeElement;
  return at instanceof HTMLElement && at.closest(".cv-work") !== null && (at.isContentEditable || at.matches("input, textarea"));
};

/** Which of them the words decide on: the one chosen, or the one that took its place. What comes is shown first. */
function useCurrent(docId: string, waiting: Waiting[]): number {
  const chosen = useChosen();
  const at = useRef(0);
  const total = waiting.length;
  const found = waiting.findIndex((one) => one.change.id === chosen);
  // The one that was here is decided: the next one took its place.
  const index = found >= 0 ? found : Math.min(at.current, Math.max(0, total - 1));
  const current = waiting[index];
  const id = current?.change.id;
  at.current = index;

  useEffect(() => {
    // With only one, there is nothing to choose. The editor may just have chosen the one it shows: that one stays.
    if (total <= 1) choose(null);
    else if (!waiting.some((one) => one.change.id === chosenNow())) choose(id!);
  }, [id, total, chosen, waiting]);
  useEffect(() => () => choose(null), []);
  // What comes is shown before it is decided.
  const some = total > 0;
  const first = useRef(current);
  first.current = current;
  useEffect(() => {
    if (some && first.current && !writing()) bring(docId, first.current.change, false);
  }, [some, docId]);
  return index;
}

/** The paragraph of a change out of date says it itself; a cell, a slide or a field of an email does not. */
const saysItself = ({ op }: Change): boolean => op.op.endsWith("_block");

/**
 * A change that waited and no longer fits leaves without a press: another one took its place, or the person
 * wrote there. It is said. `deciding`: those of a decision on its way, which says its own with `tell`.
 */
function useGone(sets: ChangeSet[]) {
  const t = useT(canvasWords);
  const deciding = useRef<ReadonlySet<string>>(new Set());
  const waited = useRef(new Set<string>());
  const tell = useCallback(
    (n: number) => {
      if (n > 0) toast({ text: n === 1 ? t("staleOne") : t("staleMany", { n }), tone: "warning" });
    },
    [t],
  );
  useEffect(() => {
    const gone = sets.flatMap((set) => set.changes)
      .filter((one) => one.status === "stale" && waited.current.has(one.id) && !deciding.current.has(one.id) && !saysItself(one));
    waited.current = new Set(waitingIn(sets).map((one) => one.change.id));
    tell(gone.length);
  }, [sets, tell]);
  return { deciding, tell };
}

/** Both, or neither, on a line. */
function AllAtOnce({ onSettle }: { onSettle: (verb: Verb) => void }) {
  const t = useT(canvasWords);
  return (
    <span className="cv-review-both">
      <Button kind="plain" onPress={() => onSettle("reject")}>{t("rejectAll")}</Button>
      <Button kind="plain" onPress={() => onSettle("accept")}>{t("acceptAll")}</Button>
    </span>
  );
}

/** While proposals wait on this document: where they are, the one shown, and all of them at once. */
export function ReviewBar({ doc, sets, place }: { doc: CanvasDoc; sets: ChangeSet[]; /** Where it is drawn. */ place: HTMLElement | null }) {
  const t = useT(canvasWords);
  const waiting = useMemo(() => waitingIn(sets), [sets]);
  const bar = useRef<HTMLDivElement>(null);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState<Verb | null>(null);
  const running = useRef(false);
  const total = waiting.length;
  const index = useCurrent(doc.id, waiting);
  const current = waiting[index];
  const sight = useSight(doc.id, current?.change);
  const { check } = sight;
  const { rest: pause, resting } = useRest();
  const { deciding, tell: tellStale } = useGone(sets);

  const show = useCallback(
    (to: number) => {
      const next = waiting[to];
      if (!next) return;
      choose(next.change.id);
      bring(doc.id, next.change);
    },
    [waiting, doc.id],
  );
  const step = (by: number) => {
    const to = (index + by + total) % total;
    const { change } = waiting[to];
    const { label, before, after } = wordsOfChange(change, doc.content);
    const action = [label, change.reason].filter(Boolean).join(". ");
    setSaid(t("changeRead", { action, before: before || t("nothing"), after: after || t("nothing") }).trim());
    show(to);
  };

  /** The words go with the last change: a keyboard that was on them goes on to the line to ask. */
  const keepFocus = () => {
    const on = document.activeElement;
    if (!bar.current?.contains(on) || !on?.matches(":focus-visible")) return () => undefined;
    const room = place?.closest("section");
    return () => requestAnimationFrame(() => {
      if (document.activeElement === document.body) room?.querySelector("textarea")?.focus();
    });
  };

  const settle = useCallback(
    async (verb: Verb): Promise<void> => {
      if (!current || running.current || resting() || !check()) return;
      running.current = true;
      setBusy(verb);
      const rest = total - 1;
      deciding.current = new Set([current.change.id]);
      try {
        const { changeSet } = await actions.settle(doc.id, current.set.id, { [verb]: [current.change.id] });
        tellStale(countOf(changeSet, [current.change.id], "stale"));
        const left = rest === 0 ? t("leftNone") : rest === 1 ? t("leftOne") : t("leftMany", { n: rest });
        setSaid(`${t(verb === "accept" ? "accepted" : "rejected")} ${left}`);
        // The next one takes the same place in the list; it is shown where it stands.
        const next = waiting[index + 1] ?? waiting[index - 1];
        if (next) {
          choose(next.change.id);
          // Not a press: a source opened meanwhile stays.
          bring(doc.id, next.change, false);
        }
      } catch {
        // The store said why; the proposal still waits.
      } finally {
        pause();
        running.current = false;
        setBusy(null);
      }
    },
    [check, current, deciding, doc.id, index, pause, resting, t, tellStale, total, waiting],
  );

  const settleAll = async (verb: Verb): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(verb);
    deciding.current = new Set(waiting.map((one) => one.change.id));
    const after = keepFocus();
    try {
      let stale = 0;
      let made: Awaited<ReturnType<typeof actions.settle>> | null = null;
      // Each set decided is one step of undo, taken or refused.
      const steps: number[] = [];
      for (const set of new Set(waiting.map((one) => one.set))) {
        const ids = waitingIn([set]).map((one) => one.change.id);
        made = await actions.settle(doc.id, set.id, { [verb]: "all" });
        stale += countOf(made.changeSet, ids, "stale");
        steps.push(countOf(made.changeSet, ids, `${verb}ed`));
      }
      const done = steps.reduce((sum, n) => sum + n, 0);
      if (made && done > 0) toastUndoable(made.doc, t("undo"), { text: t(`${verb}ed${done === 1 ? "One" : "Many"}`), tone: verb === "accept" ? "success" : undefined, stay: false }, steps.filter(Boolean).length);
      tellStale(stale);
      after();
    } catch {
      // The store said why; what was not settled still waits.
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  useEffect(
    () => answerCommands((command) => {
        if (!current || (command !== "acceptChange" && command !== "rejectChange")) return false;
        void settle(command === "acceptChange" ? "accept" : "reject");
        return true;
      }),
    [current, settle],
  );

  const told = sight.told && current ? wordsOfChange(current.change, doc.content) : null;
  const one = total === 1;
  // With only one, its message can take it back.
  const decide = (verb: Verb) => void (one ? !resting() && check() && settleAll(verb) : settle(verb));
  return (
    <>
      <p className="unseen" role="status">{said}</p>
      {current && place && createPortal(
        <div ref={bar} className="cv-review" role="toolbar" aria-label={t("review")} data-testid="cv-review">
          {told && (
            <p className="cv-review-told">
              {told.label} {told.before && <del>{told.before}</del>} {told.after && <ins>{told.after}</ins>}
            </p>
          )}
          <ReadFrom set={current.set} change={current.change} />
          {!one && (
            <span className="cv-review-all">
              <span className="cv-review-at">
                <IconButton icon="chevron-up" label={t("previous")} onPress={() => step(-1)} />
                <span className="cv-review-count">
                  <span aria-hidden="true">{`${index + 1} / ${total}`}</span>
                  <span className="unseen">{t("reviewAt", { n: index + 1, total })}</span>
                </span>
                <IconButton icon="chevron-down" label={t("next")} onPress={() => step(1)} />
              </span>
              <AllAtOnce onSettle={(verb) => void settleAll(verb)} />
            </span>
          )}
          <span className="cv-review-one">
            {sight.offered && <Button key="no" busy={busy === "reject"} onPress={() => decide("reject")}>{t("reject")}</Button>}
            <Button key="yes" kind="solid" busy={busy === "accept"} onPress={() => (sight.offered ? decide("accept") : sight.show())}>{t(sight.offered ? "accept" : "showChange")}</Button>
          </span>
        </div>,
        place,
      )}
    </>
  );
}
