import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { actions, client, useMe, useSettings, useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { shellWords } from "../../i18n/shell.js";
import { Button, IconButton, State, useOneSide, useRoomRight } from "@cocoon/kit";
import { go, type Route } from "../areas.js";
import { area } from "./Boundary.js";
import { useHiddenChange } from "./changed.js";
import { DropZone } from "./DropZone.js";
import { Handle, within } from "./Handle.js";
import { PageBar } from "./PageBar.js";
import { Sides } from "./Sides.js";
import { useSides } from "./useSides.js";
import "./Workspace.css";

const Canvas = area(async () => (await import("../canvas/Canvas.js")).Canvas);
const Chat = area(async () => (await import("../chat/Chat.js")).Chat);

/** Reads the conversation, and says when it cannot be opened. */
function useOpening(sessionId: string) {
  const known = useStore((state) => !!state.details[sessionId]);
  const [failed, setFailed] = useState(false);
  const read = useCallback(() => {
    setFailed(false);
    // Not `actions.openSession`: this place says the failure itself, a toast would say it twice.
    client().session(sessionId).catch(() => setFailed(true));
  }, [sessionId]);
  useEffect(read, [read]);
  return { known, failed: failed && !known, read };
}

function NotOpen({ failed, onAgain }: { failed: boolean; onAgain: () => void }) {
  const t = useT(shellWords);
  if (!failed) {
    return <main className="sh-centre sh-late" id="main" tabIndex={-1}><State kind="wait" title={t("opening")} /></main>;
  }
  const acts = (
    <>
      <Button onPress={() => go({ page: "home" })}>{t("goHome")}</Button>
      <Button onPress={onAgain}>{t("again")}</Button>
    </>
  );
  return (
    <main className="sh-centre" id="main" tabIndex={-1}>
      <State kind="failed" title={t("goneTitle")} line={t("goneLine")} acts={acts} />
    </main>
  );
}

/** The width follows the hand at once, and is kept in the settings when it is let go. */
function useShare() {
  const kept = useSettings().chatWidth;
  const [moving, setMoving] = useState<number | null>(null);
  const keep = (next: number) => {
    setMoving(null);
    actions.patchSettings({ chatWidth: next }).catch(() => undefined);
  };
  return { share: within(moving ?? kept, window.innerWidth), moving: moving !== null, move: setMoving, keep };
}

export function Workspace({ sessionId, route }: { sessionId: string; route: Route }) {
  const { known, failed, read } = useOpening(sessionId);
  const home = useMe().kind !== "phone";
  if (known) return <Sided sessionId={sessionId} route={route} home={home} />;
  return (
    <div className="sh-page">
      {home && <PageBar route={route} />}
      <NotOpen failed={failed} onAgain={read} />
    </div>
  );
}

/** One tree for the three shapes: neither side is ever made again, so no draft and no place is lost. */
function Sided({ sessionId, route, home }: { sessionId: string; route: Route; home: boolean }) {
  const t = useT(shellWords);
  const { chatSide, shortcuts } = useSettings();
  const narrow = useOneSide();
  // One plain fact and not the session: its words change many times a second.
  const hasWork = useStore(({ details: { [sessionId]: session } }) => !!session && (session.activeDocId !== null || session.docs.length > 0));
  const { open, side, chat, canvas, opener, showChat, showCanvas } = useSides(hasWork, narrow);
  const { share, moving, move, keep } = useShare();
  const moved = useHiddenChange(sessionId, side);

  const mode = !hasWork ? "alone" : narrow ? "one" : "beside";
  useRoomRight(chat, mode === "beside" && open && chatSide === "right");
  return (
    <div
      className="sh-work"
      data-mode={mode}
      data-chat={chatSide}
      data-open={open || undefined}
      data-side={side}
      data-moving={moving || undefined}
      style={{ "--sh-share": share } as CSSProperties}
    >
      {mode === "alone" && home && <PageBar route={route} />}
      {hasWork && (
        <main ref={canvas} className="sh-canvas" id="main" tabIndex={-1} aria-label={t("work")} inert={mode === "one" && side !== "canvas"}>
          <Canvas sessionId={sessionId} />
        </main>
      )}
      {mode === "beside" && open && (
        <div className="sh-edge"><Handle side={chatSide} share={share} onMove={move} onKeep={keep} /></div>
      )}
      <section
        key="chat"
        ref={chat}
        className="sh-chat"
        id={hasWork ? undefined : "main"}
        aria-label={t("conversation")}
        tabIndex={-1}
        inert={mode === "one" ? side !== "chat" : mode === "beside" && !open}
      >
        <Chat sessionId={sessionId} place={hasWork ? "beside" : "alone"} />
      </section>
      {mode === "beside" && !open && (
        <span className="sh-bring">
          <IconButton ref={opener} icon="chat" label={t("showChat")} keys={shortcuts.focusChat} onPress={() => showChat(true)} />
        </span>
      )}
      {mode === "one" && <Sides side={side} moved={moved} home={home} onSide={(next) => (next === "chat" ? showChat(false) : showCanvas(false))} />}
      <DropZone sessionId={sessionId} />
    </div>
  );
}
