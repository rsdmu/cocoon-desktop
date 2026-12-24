import type { CanvasDoc, SessionDetail } from "@cocoon/shared";
import { useT } from "../../i18n/index.js";
import { chatWords, firstWords, suggestions } from "../../i18n/chat.js";
import { useDoc, useLocale } from "../../client/store.js";
import { tell } from "../areas.js";

/** Nothing in it: there is nothing to shorten or to correct. */
function isBlank({ content }: CanvasDoc): boolean {
  switch (content.kind) {
    case "text":
      return content.blocks.every((block) => "runs" in block && block.runs.every((run) => !run.text.trim()));
    case "email":
      return !content.email.subject.trim() && content.email.blocks.every((block) => "runs" in block && block.runs.every((run) => !run.text.trim()));
    case "sheet":
      return content.sheets.every((sheet) => sheet.rows.every((row) => row.every((cell) => !cell || cell.value === null || cell.value === "")));
    case "slides":
      return content.slides.length === 0;
    case "source":
      return false;
  }
}

/** Nothing said yet: three first requests, for what is open on the left. */
export function Empty({ detail }: { detail: SessionDetail }) {
  const t = useT(chatWords);
  const locale = useLocale();
  const doc = detail.docs.find((one) => one.id === detail.activeDocId);
  const open = useDoc(detail.activeDocId);
  const kind = doc?.kind ?? "none";
  const requests = open && kind !== "none" && kind !== "source" && isBlank(open) ? firstWords[kind] : suggestions[kind];
  return (
    <div className="ch-empty">
      <h3>{t("emptyTitle")}</h3>
      <ul aria-label={t("suggestions")}>
        {requests[locale].map((text) => (
          <li key={text}>
            <button type="button" onClick={() => tell("compose", { text, focus: true })}>
              {text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
