import { useId, type ReactNode } from "react";
import { IconButton } from "@cocoon/kit";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { go } from "../areas.js";
import "./Place.css";

interface PlaceProps {
  title: string;
  titleId?: string;
  /** One press deeper than the settings: the way back stands over the title. */
  deeper?: boolean;
  /** What can be done with the whole of it, and what is said of it. */
  acts?: ReactNode;
  children: ReactNode;
  "data-testid"?: string;
}

/**
 * A page of lists, the same everywhere. In a wide window what it is and what is done there stand in a first
 * column and stay in sight, the rows beside them; in a narrower one, over them.
 */
export function Place({ title, titleId, deeper = true, acts, children, "data-testid": testId }: PlaceProps) {
  const t = useT(shellWords);
  const own = useId();
  const id = titleId ?? own;
  return (
    <section className="pl" aria-labelledby={id} data-testid={testId}>
      <header className={deeper ? "pl-head is-deeper" : "pl-head"}>
        {deeper ? <IconButton icon="back" label={t("settings")} onPress={() => go({ page: "settings" })} /> : null}
        <h1 id={id} tabIndex={-1}>{title}</h1>
        {acts ? <div className="pl-acts">{acts}</div> : null}
      </header>
      <div className="pl-rows">{children}</div>
    </section>
  );
}

/** The same edges for what has no title yet: a wait, or a place that is closed here. */
export const PlaceAlone = ({ children }: { children: ReactNode }) => <div className="pl is-alone">{children}</div>;
