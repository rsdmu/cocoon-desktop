import { useState } from "react";
import type { Citation, LocaleCode } from "@cocoon/shared";
import { Chip } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { chatWords } from "../../i18n/chat.js";
import { useLocale } from "../../client/store.js";
import { tell } from "../areas.js";

const SHOWN = 4;
const FRENCH: Record<string, string> = { line: "ligne", paragraph: "paragraphe", slide: "diapositive", sheet: "feuille", section: "section", row: "ligne", cell: "cellule" };

/** The place comes from the reader of files in English: « page 3, line 12 », « paragraphs 1–3 ». */
export function placeOf(location: string, locale: LocaleCode): string {
  if (locale === "en") return location;
  return location.replace(/\b([a-z]+?)(s?)(?= \d)/gi, (word, one: string, many: string) => (FRENCH[one.toLowerCase()] ? FRENCH[one.toLowerCase()] + many : word));
}

export function Sources({ sessionId, citations }: { sessionId: string; citations: Citation[] }) {
  const t = useT(chatWords);
  const locale = useLocale();
  const [all, setAll] = useState(false);

  const said = new Map<string, Citation>();
  for (const citation of citations) {
    const place = placeOf(citation.location, locale);
    const label = place ? `${citation.fileName}, ${place}` : citation.fileName;
    if (!said.has(label)) said.set(label, citation);
  }
  const chips = [...said];
  if (!chips.length) return null;
  const more = chips.length - SHOWN;
  return (
    <ul className="ch-tags" aria-label={t("sources")}>
      {(all || more <= 1 ? chips : chips.slice(0, SHOWN)).map(([label, citation]) => (
        <li key={label}>
          <Chip
            label={label}
            onPress={() => {
              tell("citation", { sessionId, citation });
            }}
          />
        </li>
      ))}
      {more > 1 && (
        <li>
          <button type="button" className="ch-more" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t("fewerSources") : t("moreSources", { n: more })}
          </button>
        </li>
      )}
    </ul>
  );
}
