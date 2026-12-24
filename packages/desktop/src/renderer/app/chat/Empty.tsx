import type { SessionDetail } from "@cocoon/shared";
import { useT } from "../../i18n/index.js";
import { chatWords, suggestions } from "../../i18n/chat.js";
import { useLocale } from "../../client/store.js";
import { tell } from "../areas.js";

/** Nothing said yet: three first requests, for what is open on the left. */
export function Empty({ detail }: { detail: SessionDetail }) {
  const t = useT(chatWords);
  const locale = useLocale();
  const doc = detail.docs.find((one) => one.id === detail.activeDocId);
  return (
    <div className="ch-empty">
      <h3>{t("emptyTitle")}</h3>
      <ul aria-label={t("suggestions")}>
        {suggestions[doc?.kind ?? "none"][locale].map((text) => (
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
