import type { ChangeSet, Change } from "@cocoon/shared";
import { useLocale } from "../../client/store.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useT } from "../../i18n/index.js";
import { tell } from "../areas.js";
import { placeOf } from "../chat/Sources.js";

/** Where the words of a change were read: quoted, so that one checks them without leaving the page. A press opens the file there. */
export function ReadFrom({ set, change }: { set: ChangeSet; change: Change }) {
  const t = useT(canvasWords);
  const locale = useLocale();
  const { sources = [] } = change;
  if (!sources.length) return null;
  return (
    <ul className="cv-review-from" aria-label={t("readFrom")}>
      {sources.map((citation, i) => (
        <li key={i}>
          <button type="button" onClick={() => tell("citation", { sessionId: set.sessionId, citation })}>
            {citation.excerpt && <q>{citation.excerpt}</q>}
            <span>{[citation.fileName, placeOf(citation.location, locale)].filter(Boolean).join(", ")}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
