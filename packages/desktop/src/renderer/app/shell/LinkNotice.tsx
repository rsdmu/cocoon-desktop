import { useEffect, useState } from "react";
import { useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Pixels } from "@cocoon/kit";

/** A link that comes back within this time was never lost for the person. */
const PATIENCE_MS = 1500;

/** Thin, over everything, in nobody's way: what is on the screen can still be read. */
export function LinkNotice() {
  const t = useT(shellWords);
  const lost = useStore((state) => state.link === "off");
  const [shown, setShown] = useState(false);
  const [was, setWas] = useState(false);

  useEffect(() => {
    if (!lost) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => {
      setShown(true);
      setWas(true);
    }, PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [lost]);

  return (
    <div className="sh-link" role="status">
      {shown ? <p><Pixels />{t("lost")}</p> : was && <span className="sh-read">{t("found")}</span>}
    </div>
  );
}
