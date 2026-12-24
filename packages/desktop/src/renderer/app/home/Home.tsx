import { useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { useT } from "../../i18n/index.js";
import { Button, Menu, Skeleton, type IconName } from "@cocoon/kit";
import { go } from "../areas.js";
import { Composer } from "../chat/Composer.js";
import { Conversations } from "./Conversations.js";
import { Examples } from "./Examples.js";
import { ModelSetup } from "./ModelSetup.js";
import { Onboarding } from "./Onboarding.js";
import { useStartWork } from "./startWork.js";
import "./Home.css";

/** A new kind of document to begin is one line here. */
const BLANKS = [
  { kind: "text", icon: "text-doc", word: "startLetter" },
  { kind: "sheet", icon: "sheet", word: "startSheet" },
  { kind: "slides", icon: "slides", word: "startSlides" },
  { kind: "email", icon: "email", word: "startEmail" },
] as const satisfies ReadonlyArray<{ kind: string; icon: IconName; word: string }>;

/** For who would rather begin with a document than with words. */
function Begin({ work: { busy, startBlank, openFile } }: { work: ReturnType<typeof useStartWork> }) {
  const t = useT(homeWords);
  // The shell already says it over the page; a closed act still tells its reason.
  const why = useStore((s) => s.link === "off") ? t("offlineWhy") : undefined;
  return (
    <div className="hm-begin">
      <Menu
        label={t("startNew")}
        items={BLANKS.map(({ kind, icon, word }) => ({ id: kind, icon, label: t(word), why, onPress: () => void startBlank(kind) }))}
        trigger={({ ref, onPress, expanded }) => (
          <Button ref={ref} kind="plain" busy={busy !== null && busy !== "open"} aria-expanded={expanded} onPress={onPress} data-testid="start-new">
            {t("startNew")}
          </Button>
        )}
      />
      <Button kind="plain" why={why} busy={busy === "open"} onPress={() => void openFile()} data-testid="open-file">{t("openFile")}</Button>
    </div>
  );
}

/** One line to write in, then what was being done. */
function Desk() {
  const t = useT(homeWords);
  const isNew = useStore((s) => s.app?.sessions.length === 0);
  // The assistant is put on the computer from there, never from a phone.
  const here = useStore((s) => s.app?.me.kind !== "phone");
  const work = useStartWork();
  return (
    <div className="hm-page">
      <h1>{t("title")}</h1>
      <div className="hm-start">
        <Composer sessionId={null} place="alone" onSent={(sessionId) => go({ page: "session", sessionId })} />
        <Begin work={work} />
      </div>
      {here && <ModelSetup />}
      {isNew ? <Examples busy={work.busy} onTry={(example) => void work.tryExample(example)} /> : <Conversations />}
    </div>
  );
}

export function Home() {
  const t = useT(homeWords);
  const state = useStore((s) => (s.app ? (s.app.settings.onboarded ? "home" : "first") : "waiting"));
  if (state === "waiting") return <div className="hm-page"><Skeleton shape="card" lines={3} label={t("waiting")} /></div>;
  return state === "first" ? <Onboarding /> : <Desk />;
}
