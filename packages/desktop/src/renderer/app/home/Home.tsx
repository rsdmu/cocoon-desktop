import { useStore } from "../../client/store.js";
import { homeWords } from "../../i18n/home.js";
import { useT } from "../../i18n/index.js";
import { Skeleton, type IconName, type MenuItem } from "@cocoon/kit";
import { go } from "../areas.js";
import { Composer } from "../chat/Composer.js";
import { changeDraft, draftKey, useDraft } from "../chat/composer/drafts.js";
import { Conversations } from "./Conversations.js";
import { Examples } from "./Examples.js";
import { ModelSetup } from "./ModelSetup.js";
import { NewFacts } from "./NewFacts.js";
import { Onboarding } from "./Onboarding.js";
import { useStartWork } from "./startWork.js";
import "./Home.css";

/** For who would rather begin with a document than with words. A new kind of it is one line here. */
const BLANKS = [
  { kind: "text", icon: "text-doc", word: "startLetter" },
  { kind: "sheet", icon: "sheet", word: "startSheet" },
  { kind: "slides", icon: "slides", word: "startSlides" },
  { kind: "email", icon: "email", word: "startEmail" },
] as const satisfies ReadonlyArray<{ kind: string; icon: IconName; word: string }>;

/** One line to write in, then what was being done. */
function Desk() {
  const t = useT(homeWords);
  const isNew = useStore((s) => s.app?.sessions.length === 0);
  // The assistant is put on the computer from there, never from a phone.
  const here = useStore((s) => s.app?.me.kind !== "phone");
  const missing = useStore((s) => s.app?.model.ready === false);
  const { busy, startBlank, openFile, tryExample } = useStartWork();
  // The shell already says it over the page; a closed act still tells its reason.
  const why = useStore((s) => s.link === "off") ? t("offlineWhy") : undefined;
  const remembers = useStore((s) => s.app?.settings.useMemory && s.app.me.kind !== "phone");
  const daily = useStore((s) => Boolean(s.app?.settings.memoryDaily));
  const { noMemory } = useDraft(draftKey(null));
  const begin: MenuItem[] = [
    { id: "new", kind: "title", label: t("startNew") },
    ...BLANKS.map(({ kind, icon, word }) => ({ id: kind, icon, label: t(word), why, onPress: () => void startBlank(kind) })),
    { id: "then", kind: "line" },
    { id: "open", icon: "folder", label: t("openFile"), why, onPress: () => void openFile() },
  ];
  const last: MenuItem[] = remembers && !noMemory ? [
    { id: "memory", icon: "eye-off" as const, label: t("withoutMemory"), onPress: () => changeDraft(draftKey(null), () => ({ noMemory: true, madeSession: null })) },
  ] : [];
  return (
    <div className="hm-page">
      <h1>{t("title")}</h1>
      <Composer sessionId={null} place="alone" begin={{ items: begin, last, busy: busy !== null }} onSent={(sessionId) => go({ page: "session", sessionId })} />
      {remembers && daily ? <NewFacts /> : null}
      {here && missing && <ModelSetup />}
      {isNew ? <Examples busy={busy} onTry={(example) => void tryExample(example)} /> : <Conversations />}
    </div>
  );
}

export function Home() {
  const t = useT(homeWords);
  const state = useStore((s) => (s.app ? (s.app.settings.onboarded ? "home" : "first") : "waiting"));
  if (state === "waiting") return <div className="hm-page"><Skeleton shape="card" lines={3} label={t("waiting")} /></div>;
  return state === "first" ? <Onboarding /> : <Desk />;
}
