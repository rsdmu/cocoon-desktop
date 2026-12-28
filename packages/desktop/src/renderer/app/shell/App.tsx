import { useEffect, useRef, useState } from "react";
import type { LocaleCode } from "@cocoon/shared";
import { actions, useLocale, useMe, useSettings, useStore } from "../../client/store.js";
import { translate, useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Toasts, leaveToasts, toast } from "@cocoon/kit";
import { goOnIn } from "../chat/composer/drafts.js";
import { go, type Route } from "../areas.js";
import { nameOf } from "../names.js";
import { useAppearance } from "./appearance.js";
import { area, Quiet } from "./Boundary.js";
import { Door } from "./Door.js";
import { answerCommands, fromHost, pressed } from "./commands.js";
import { markWindow, onHostCommand } from "./host.js";
import { LinkNotice } from "./LinkNotice.js";
import { DropZone } from "./DropZone.js";
import { pickAndOpen } from "./openFiles.js";
import { PageBar } from "./PageBar.js";
import { useKeyboardRoom } from "./room.js";
import { useRoute } from "./route.js";
import { ShortcutsDialog } from "./ShortcutsDialog.js";
import { RecordingElsewhere } from "../voice/Elsewhere.js";
import { waitingCode } from "./who.js";
import "./App.css";

const Workspace = area(async () => (await import("./Workspace.js")).Workspace);
const Home = area(async () => (await import("../home/Home.js")).Home);
const Connections = area(async () => (await import("../connectors/Connectors.js")).ConnectorsPage);
const Plugins = area(async () => (await import("../plugins/Plugins.js")).PluginsPage);
const Devices = area(async () => (await import("../devices/Devices.js")).DevicesPage);
const Settings = area(async () => (await import("../settings/Settings.js")).SettingsPage);
const Requests = area(async () => (await import("../devices/Devices.js")).DeviceRequests);

function Page({ route }: { route: Exclude<Route, { page: "session" }> }) {
  switch (route.page) {
    case "home":
      return <Home />;
    case "connections":
      return <Connections id={route.id} />;
    case "plugins":
      return <Plugins id={route.id} />;
    case "devices":
      return <Devices />;
    case "settings":
      return <Settings section={route.section} />;
  }
}

function useTitle(route: Route): void {
  const t = useT(shellWords);
  const name = useStore((state) => {
    if (route.page !== "session") return "";
    const session = state.app?.sessions.find((one) => one.id === route.sessionId) ?? state.details[route.sessionId];
    return session ? nameOf(session, "") : "";
  });
  const title = route.page === "home" ? "Cocoon" : `${route.page === "session" ? name || t("untitled") : t(route.page)} – Cocoon`;
  useEffect(() => {
    document.title = title;
  }, [title]);
}

/** A new page is a new place: the reader and the keyboard begin at its content. */
function useArrival(place: string): void {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    leaveToasts();
    const main = document.getElementById("main");
    if (main && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
  }, [place]);
}

/** The download takes long: wherever the person is by then, its end is told. */
function useAssistantReady(): void {
  const t = useT(shellWords);
  const ready = useStore((state) => state.app?.model.ready);
  const before = useRef(ready);
  useEffect(() => {
    if (before.current === false && ready) toast({ text: t("nowReady"), tone: "success" });
    before.current = ready;
  }, [ready, t]);
}

/** One at a time: a key held or pressed twice does not begin two conversations. */
let starting = false;
async function startConversation(): Promise<void> {
  if (starting) return;
  starting = true;
  try {
    const { id } = await actions.newSession();
    goOnIn(id);
    go({ page: "session", sessionId: id });
  } catch {
    // Already said in a toast.
  } finally {
    starting = false;
  }
}

function useCommands(sessionId: string | null, locale: LocaleCode, showKeys: () => void): void {
  const { shortcuts } = useSettings();
  const picker = useStore((state) => state.app?.host.nativePicker ?? false);

  useEffect(
    () =>
      answerCommands((command) => {
        switch (command) {
          case "newSession":
            void startConversation();
            return true;
          case "open":
            void pickAndOpen(sessionId, picker, locale);
            return true;
          case "shortcuts":
            showKeys();
            return true;
          case "settings":
          case "home":
            go({ page: command });
            return true;
          default:
            return false;
        }
      }),
    [sessionId, picker, locale, showKeys],
  );

  useEffect(() => {
    const down = (event: KeyboardEvent) => pressed(event, shortcuts);
    window.addEventListener("keydown", down);
    const stop = onHostCommand(fromHost);
    return () => {
      window.removeEventListener("keydown", down);
      stop();
    };
  }, [shortcuts]);
}

const ASK_AGAIN_MS = 1500;

function WaitingPhone({ code }: { code: string }) {
  useEffect(() => {
    // What it may see comes with the yes, so all is read again. A no takes its token away, and `Boot` says it.
    const timer = setInterval(() => void actions.refresh().catch(() => undefined), ASK_AGAIN_MS);
    return () => clearInterval(timer);
  }, []);
  return <Door state={{ kind: "waiting", code }} />;
}

export function App() {
  const code = useStore(waitingCode);
  return code === null ? <Open /> : <WaitingPhone code={code} />;
}

function Open() {
  const settings = useSettings();
  const locale = useLocale();
  const me = useMe();
  const asked = useRoute();
  const [keys, setKeys] = useState(false);
  const showKeys = useRef(() => setKeys(true)).current;
  // A paired phone was given one conversation: whatever its address says, it is there.
  const route: Route = me.kind === "phone" && me.scope.sessionId ? { page: "session", sessionId: me.scope.sessionId } : asked;
  const sessionId = route.page === "session" ? route.sessionId : null;
  const t = translate(shellWords, locale);

  useEffect(() => markWindow(), []);
  useAppearance(settings);
  useKeyboardRoom();
  useTitle(route);
  useAssistantReady();
  useArrival(sessionId ?? route.page);
  useCommands(sessionId, locale, showKeys);

  return (
    <div className="sh-app">
      <button type="button" className="sh-skip" onClick={() => document.getElementById("main")?.focus()}>{t("skip")}</button>
      {route.page === "session" ? (
        <Workspace key={route.sessionId} sessionId={route.sessionId} route={route} />
      ) : (
        <div className="sh-page">
          <PageBar route={route} />
          <main className="sh-main" id="main" tabIndex={-1}>
            <Page key={route.page} route={route} />
          </main>
          <DropZone sessionId={null} closed={route.page !== "home" || !settings.onboarded} />
        </div>
      )}
      <LinkNotice />
      <RecordingElsewhere sessionId={sessionId} />
      <ShortcutsDialog open={keys} onClose={() => setKeys(false)} />
      <Quiet><Requests /></Quiet>
      <Toasts />
    </div>
  );
}
