import type { Example } from "@cocoon/shared";
import { useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { useSay, useT } from "../../i18n/index.js";
import { List, Pixels, Row } from "@cocoon/kit";

/** Enough to understand what can be asked. */
const SHOWN = 4;
const NONE: Example[] = [];

/** In the place of the conversations, until there is one. */
export function Examples({ busy, onTry }: { busy: string | null; onTry: (example: Example) => void }) {
  const t = useT(homeWords);
  const say = useSay();
  const examples = useStore((s) => s.app?.examples ?? NONE);
  if (!examples.length) return null;
  return (
    <section className="hm-section">
      <header><h2>{t("examples")}</h2></header>
      <List label={t("examples")} lined>
        {examples.slice(0, SHOWN).map((example) => (
          <Row
            key={example.id}
            title={say(example.title)}
            end={busy === example.id ? <Pixels label={t("opening")} /> : undefined}
            onPress={() => onTry(example)}
            data-testid={`example-${example.id}`}
          />
        ))}
      </List>
    </section>
  );
}
