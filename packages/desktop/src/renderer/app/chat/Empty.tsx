import { blockText, type DocContent, type SessionDetail } from "@cocoon/shared";
import { useT } from "../../i18n/index.js";
import { beginnings, chatWords, suggestions } from "../../i18n/chat.js";
import { useLocale, useStore } from "../../client/store.js";
import { tell } from "../areas.js";

const isBlank = (content: DocContent): boolean => {
  switch (content.kind) {
    case "text": return content.blocks.every((block) => block.type !== "image" && !blockText(block).trim());
    case "sheet": return content.sheets.every((sheet) => sheet.rows.every((row) => row.every((cell) => cell.value === null && !cell.formula)));
    case "slides": return content.slides.every((one) => !one.title.trim() && !one.table && !one.chart && [...one.bullets, ...(one.bulletsRight ?? [])].every((line) => !line.trim()));
    case "email": return !content.email.replyTo && !content.email.subject.trim() && content.email.blocks.every((block) => !blockText(block).trim());
    case "source": return false;
  }
};

/** Nothing said yet: three first requests, for what is open on the left. */
export function Empty({ detail }: { detail: SessionDetail }) {
  const t = useT(chatWords);
  const locale = useLocale();
  const doc = detail.docs.find((one) => one.id === detail.activeDocId);
  const blank = useStore((state) => {
    const content = doc && state.docs[doc.id]?.content;
    return Boolean(content && isBlank(content));
  });
  const kind = doc?.kind ?? "none";
  const offered = blank && kind !== "source" && kind !== "none" ? beginnings[kind] : suggestions[kind];
  return (
    <div className="ch-empty">
      <h3>{t("emptyTitle")}</h3>
      <ul aria-label={t("suggestions")}>
        {offered[locale].map((text) => (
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
