import { useEffect, useState } from "react";
import { App } from "../../app/shell/App.js";
import { Door, type DoorState } from "../../app/shell/Door.js";
import { stateCell } from "../../client/state.js";

const DOORS: Record<string, DoorState> = {
  starting: { kind: "starting" },
  signed_out: { kind: "signed_out" },
  off: { kind: "off" },
  refused: { kind: "refused" },
  waiting: { kind: "waiting", code: "4071" },
};

/** `&door=waiting` for what stands before the app, `&lost` for a link that is gone, `&setup` without the assistant, `#/s/<id>` for a conversation. */
export default function ShellArea() {
  const query = new URLSearchParams(window.location.search);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const state = stateCell.get();
    const { app } = state;
    // The phone of the office that waits asks its question over every page: only with `&ask`.
    const devices = app?.devices.filter((one) => query.has("ask") || one.status !== "waiting") ?? [];
    const model = app && query.has("setup") ? { ...app.model, ready: false } : app?.model;
    stateCell.set({ ...state, app: app && { ...app, devices, model: model! }, link: query.has("lost") ? "off" : state.link });
    setReady(true);
  }, []);
  const door = DOORS[query.get("door") ?? ""];
  if (!ready) return null;
  return door ? <Door state={door} onAgain={() => window.location.reload()} /> : <App />;
}
