import { useCallback, useEffect, useState } from "react";
import type { LocaleCode } from "@cocoon/shared";
import { translate } from "../i18n/index.js";
import { wordWords } from "../i18n/word.js";
import { client, setSelection, startStore, useLocale } from "../client/store.js";
import { getState } from "../client/state.js";
import type { CocoonClient } from "../client/types.js";
import { Button, Pixels, State, Toasts, toast } from "@cocoon/kit";
import { createBridge } from "./bridge.js";
import { createLink, type Link } from "./link.js";
import { officeIsDark, officeLocale, openOffice, savedSession, saveSession, type OfficeApi, type OfficeState } from "./office.js";
import { Pane } from "./Pane.js";
import { paneClient } from "./paneClient.js";
import { signIn, type SignIn, type SignInDeps } from "./signIn.js";
import "./Word.css";

export interface WordAppProps extends Omit<SignInDeps, "client"> {
  /** Makes the client; it calls back when Cocoon no longer knows this pane. */
  connect: (onSignedOut: () => void) => CocoonClient;
  /** Loads the page again. The harness gives its own. */
  reload?: () => void;
}

type Stage =
  | { at: "office"; state: null | Exclude<OfficeState, { kind: "ready" }> }
  | { at: "sign"; state: SignIn }
  | { at: "failed" }
  | { at: "in"; link: Link };

type Ready = Extract<OfficeState, { kind: "ready" }>;

/** Word's theme, read again when the person comes back to the pane: Word does not tell every change. */
function useWordTheme(office: OfficeApi | null): void {
  useEffect(() => {
    const paint = () => {
      const dark = officeIsDark(office);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.classList.toggle("light", !dark);
    };
    paint();
    window.addEventListener("focus", paint);
    document.addEventListener("visibilitychange", paint);
    return () => {
      window.removeEventListener("focus", paint);
      document.removeEventListener("visibilitychange", paint);
    };
  }, [office]);
}

/** From Word to the first word of the conversation: Office, Cocoon, a yes, the document. */
export function WordApp({ connect, session, everyMs, retryMs, reload = () => window.location.reload() }: WordAppProps) {
  const [ready, setReady] = useState<Ready | null>(null);
  const [stage, setStage] = useState<Stage>({ at: "office", state: null });
  /** Goes up to ask for a new code. */
  const [round, setRound] = useState(0);
  const locale = officeLocale(ready?.office ?? null);
  useWordTheme(ready?.office ?? null);

  useEffect(() => {
    let live = true;
    void openOffice().then((state) => {
      if (!live) return;
      if (state.kind === "ready") setReady(state);
      else setStage({ at: "office", state });
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let link: Link | null = null;
    let live = true;
    const t = translate(wordWords, officeLocale(ready.office));
    setStage({ at: "sign", state: { step: "connecting" } });

    // While the pane signs in, a refused token is only a reason to ask for a code.
    const base = connect(() => {
      if (!live || !link) return;
      session.forget();
      setRound((n) => n + 1);
    });
    const enter = async () => {
      const pane = paneClient(base, {
        locale: officeLocale(ready.office),
        beforeSend: async (sessionId) => {
          if (!link || link.state.get().sessionId !== sessionId) return null;
          // A document that cannot be read now does not stop the question: the pane says it is behind.
          await link.sync().catch(() => undefined);
          return link.state.get().docId;
        },
        settle: (docId, setId, choice, settle) => (link ? link.settle(docId, setId, choice, settle) : settle(docId, setId, choice)),
        onChanges: (changeSet) => void link?.follow(changeSet),
      });
      try {
        await startStore(pane);
        if (!live) return;
        link = createLink({
          bridge: createBridge(ready.office, ready.word),
          client: client(),
          untitled: t("untitled"),
          changeSet: (docId, setId) => getState().changeSets[docId]?.find((one) => one.id === setId),
          onMissed: () => toast({ text: t("missed"), tone: "warning", stay: true }),
          savedSession: () => savedSession(ready.office),
          saveSession: (id) => saveSession(ready.office, id),
          onSelection: setSelection,
        });
        await link.start();
        if (live) setStage({ at: "in", link });
      } catch {
        if (live) setStage({ at: "failed" });
      }
    };

    const stop = signIn({ client: base, session, everyMs, retryMs }, (state) => {
      setStage({ at: "sign", state });
      if (state.step === "in") void enter();
    });
    return () => {
      live = false;
      stop();
      link?.stop();
    };
  }, [ready, round, connect, session, everyMs, retryMs]);

  const again = useCallback(() => setRound((n) => n + 1), []);
  return (
    <main className="wd-app">
      {stage.at === "in" ? <Inside link={stage.link} /> : <Gate stage={stage} locale={locale} onAgain={again} onReload={reload} />}
      <Toasts />
    </main>
  );
}

function Inside({ link }: { link: Link }) {
  const locale = useLocale();
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return <Pane link={link} />;
}

/** Everything that can stand before the conversation, one message at a time, with the next act. */
function Gate({ stage, locale, onAgain, onReload }: { stage: Exclude<Stage, { at: "in" }>; locale: LocaleCode; onAgain: () => void; onReload: () => void }) {
  const t = translate(wordWords, locale);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  if (stage.at === "failed") {
    return <State kind="failed" title={t("failedTitle")} line={t("failedLine")} acts={<Button kind="solid" onPress={onAgain}>{t("tryAgain")}</Button>} />;
  }
  if (stage.at === "office") {
    switch (stage.state?.kind) {
      case "missing":
        return <State kind="failed" scene="plug" title={t("missingTitle")} line={t("missingLine")} acts={<Button kind="solid" onPress={onReload}>{t("tryAgain")}</Button>} />;
      case "outside":
        return <State kind="empty" title={t("outsideTitle")} line={t("outsideLine")} />;
      case "old":
        return <State kind="failed" title={t("oldTitle")} line={t("oldLine")} />;
      default:
        return <State kind="wait" title={t("opening")} />;
    }
  }
  switch (stage.state.step) {
    case "closed":
      return <State kind="wait" scene="plug" title={t("closedTitle")} line={t("closedLine")} />;
    case "refused":
      return <State kind="failed" scene="plug" title={t("refusedTitle")} line={t("refusedLine")} acts={<Button kind="solid" onPress={onAgain}>{t("askAgain")}</Button>} />;
    case "code":
      return <Code code={stage.state.code} locale={locale} />;
    default:
      return <State kind="wait" title={t("opening")} />;
  }
}

function Code({ code, locale }: { code: string; locale: LocaleCode }) {
  const t = translate(wordWords, locale);
  return (
    <section className="wd-code" aria-labelledby="wd-code-title">
      <h1 id="wd-code-title">{t("codeTitle")}</h1>
      <p className="wd-digits" role="img" aria-label={t("codeRead", { code: [...code].join(" ") })}>
        {[...code].map((digit, i) => <span key={i} aria-hidden="true">{digit}</span>)}
      </p>
      <p className="wd-quiet">{t("codeLine")}</p>
      <p className="wd-waits" role="status"><Pixels /> {t("codeWaits")}</p>
    </section>
  );
}
