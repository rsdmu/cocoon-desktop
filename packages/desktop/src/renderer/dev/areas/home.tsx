import { useState } from "react";
import type { ModelSetupProgressEvent } from "@cocoon/shared";
import { getState, update } from "../../client/state.js";
import { Home } from "../../app/home/Home.js";
import { Toasts } from "@cocoon/kit";

/** /dev/index.html?area=home&state=first | empty | missing | downloading | failed | offline */
const progress = (phase: ModelSetupProgressEvent["phase"]): ModelSetupProgressEvent => ({
  operation: "install", phase, bytesDownloaded: 1.2e9, totalBytes: 2.8e9, percent: 43, messageEn: "", messageFr: "",
});

function arrange(state: string | null): void {
  const { app } = getState();
  if (!app) return;
  const first = state?.startsWith("first") ?? false;
  const ready = state === null || state === "first" || state === "empty" || state === "offline";
  update((s) => ({
    ...s,
    link: state === "offline" ? "off" : s.link,
    modelProgress: state?.endsWith("downloading") ? progress("downloading") : state === "failed" ? progress("error") : null,
    app: {
      ...app,
      settings: { ...app.settings, onboarded: !first },
      sessions: state === "empty" || first ? [] : app.sessions,
      grants: state === "empty" || first ? [] : app.grants,
      model: { ...app.model, ready, installedModelPresent: ready },
    },
  }));
}

export default function HomeArea() {
  useState(() => arrange(new URLSearchParams(location.search).get("state")));
  return (
    <>
      <Home />
      <Toasts />
    </>
  );
}
