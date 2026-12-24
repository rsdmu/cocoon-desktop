import type { LocaleCode } from "@cocoon/shared";
import { translate } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Button, State } from "@cocoon/kit";
import "./App.css";

export type DoorState =
  | { kind: "starting" }
  | { kind: "signed_out" }
  | { kind: "off" }
  | { kind: "refused" }
  /** A phone that was not allowed yet: the same digits stand on the computer. */
  | { kind: "waiting"; code: string };

/** Before the store, and so before the settings: the language is the one of the browser. */
const doorLocale = (): LocaleCode => (navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en");

/** What stands before the app when it cannot be opened yet. Always a whole page, with the next act. */
export function Door({ state, onAgain }: { state: DoorState; onAgain?: () => void }) {
  const t = translate(shellWords, doorLocale());
  const again = <Button kind="solid" onPress={onAgain ?? (() => window.location.reload())}>{t("again")}</Button>;
  return (
    <main className={`sh-door${state.kind === "starting" ? " sh-late" : ""}`} aria-live="polite">
      {state.kind === "starting" && <State kind="wait" title={t("startingTitle")} />}
      {state.kind === "signed_out" && <State kind="empty" scene="desk" title={t("signedOutTitle")} line={t("signedOutLine")} acts={again} />}
      {state.kind === "off" && <State kind="failed" title={t("offTitle")} line={t("offLine")} acts={again} />}
      {state.kind === "refused" && <State kind="failed" title={t("refusedTitle")} line={t("refusedLine")} />}
      {state.kind === "waiting" && (
        <State
          kind="wait"
          title={t("waitTitle")}
          line={
            <>
              <span className="sh-code" aria-label={t("waitCode", { code: state.code.split("").join(" ") })} role="img">
                {state.code.split("").map((digit, i) => <span key={i}>{digit}</span>)}
              </span>
              {t("waitLine")}
            </>
          }
        />
      )}
    </main>
  );
}
