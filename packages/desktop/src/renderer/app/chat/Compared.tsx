import { useState } from "react";
import type { Comparison, Difference } from "@cocoon/shared";
import { useLocale } from "../../client/store.js";
import { chatWords, counted } from "../../i18n/chat.js";
import { plural, useSay, useT } from "../../i18n/index.js";
import { tell } from "../areas.js";
import { diffRuns, rewritten, type Piece } from "../canvas/text/proposals.js";
import { placeOf } from "./Sources.js";
import "./Compared.css";

const SHOWN = 6;
/** What stands on each side of a change, so that one knows where it is. */
const AROUND = 32;

/** Words that stay are kept only near a change: a clause of ten lines for one date is not read. */
function near(pieces: Piece[]): Piece[] {
  return pieces.map((piece, i) => {
    const [first, last] = [i === 0, i === pieces.length - 1];
    if (piece.kind !== "same" || piece.text.length <= (first || last ? 1 : 2) * AROUND + 8) return piece;
    const start = piece.text.slice(0, AROUND).replace(/\s+\S*$/, "");
    const end = piece.text.slice(-AROUND).replace(/^\S*\s+/, "");
    return { ...piece, text: `${first ? "" : start}${first || last ? "" : " "}… ${last ? "" : end}`.replace(/… $/, last ? "…" : "… ") };
  });
}

function piecesOf({ kind, before, after }: Difference): Piece[] {
  if (kind === "added") return [{ kind: "ins", text: after }];
  if (kind === "moved") return [{ kind: "same", text: after }];
  if (kind === "removed") return [{ kind: "del", text: before }];
  const pieces = diffRuns([{ text: before }], [{ text: after }]);
  return rewritten(pieces) ? [{ kind: "del", text: before }, { kind: "same", text: " " }, { kind: "ins", text: after }] : near(pieces);
}

function Words({ one }: { one: Difference }) {
  return (
    <span className="ch-diff-words">
      {piecesOf(one).map((piece, i) =>
        piece.kind === "del" ? <del key={i}>{piece.text}</del> : piece.kind === "ins" ? <ins key={i}>{piece.text}</ins> : <span key={i}>{piece.text}</span>)}
    </span>
  );
}

const KINDS = { added: "diffAdded", removed: "diffRemoved", moved: "diffMoved" } as const;

function Row({ one, sessionId }: { one: Difference; sessionId: string }) {
  const t = useT(chatWords);
  const locale = useLocale();
  // What is gone stands only in the old version.
  const citation = one.to ?? one.from;
  const placed = (one.kind === "moved" ? [one.from, one.to] : [citation]).flatMap((at) => (at?.location ? [placeOf(at.location, locale)] : []));
  const place = [...new Set(placed)].join(" → ");
  const kind = one.kind === "changed" ? null : t(KINDS[one.kind]);
  const inside = (
    <>
      {one.say && <span className="ch-diff-say">{one.say}</span>}
      <Words one={one} />
      {(kind || place) && <span className="ch-diff-place">{[kind, place].filter(Boolean).join(" · ")}</span>}
    </>
  );
  if (!citation) return <div className="ch-diff">{inside}</div>;
  return <button type="button" className="ch-diff" onClick={() => tell("citation", { sessionId, citation })}>{inside}</button>;
}

/** The same list in plain text, to copy: an answer to a landlord begins there. Nothing is struck there: a word says what came and what went. */
export function comparedText({ differences }: Comparison, t: (key: "diffAdded" | "diffRemoved" | "diffMoved" | "diffChanged" | "diffCopied", values?: Record<string, string>) => string): string {
  return differences
    .map(({ kind, say, before, after }) => {
      const words = (kind === "changed" ? [before, after] : [after || before]).map((one) => `« ${one} »`).join(" → ");
      return `- ${say ? `${say} ` : ""}${t("diffCopied", { kind: t(kind === "changed" ? "diffChanged" : KINDS[kind]), words })}`;
    })
    .join("\n");
}

/** All that differs between two versions, in the order one reads. A press shows the place. */
export function Compared({ sessionId, compared }: { sessionId: string; compared: Comparison }) {
  const t = useT(chatWords);
  const say = useSay();
  const locale = useLocale();
  const [all, setAll] = useState(false);
  const { before, after, differences, notes } = compared;
  const more = differences.length - SHOWN;
  const shown = all || more <= 1 ? differences : differences.slice(0, SHOWN);
  return (
    <section className="ch-compared" aria-label={t("differences")}>
      <p className="ch-compared-of">
        {before.fileName} <span aria-hidden="true">→</span><span className="ch-read">{t("comparedTo")}</span> {after.fileName}
        {differences.length > 0 && ` · ${plural(locale, differences.length, ...counted.differences[locale])}`}
      </p>
      {!differences.length && <p>{t("noDifference")}</p>}
      {shown.length > 0 && <ol className="ch-diffs">{shown.map((one) => <li key={one.id}><Row one={one} sessionId={sessionId} /></li>)}</ol>}
      {more > 1 && (
        <button type="button" className="ch-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t("fewerSources") : t("moreSources", { n: more })}
        </button>
      )}
      {notes.map((note, i) => <p key={i} className="ch-compared-of">{say(note)}</p>)}
    </section>
  );
}
