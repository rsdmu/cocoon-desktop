import { useState } from "react";
import type { ModelSetupProgressEvent } from "@cocoon/shared";
import { getState, update } from "../../client/state.js";
import { Home } from "../../app/home/Home.js";
import { Toasts } from "@cocoon/kit";

/** /dev/index.html?area=home&state=first | first-missing | first-tight | empty | missing | checking | downloading | verifying | failed | tight | weak | broken | full | first-weak | offline */
const progress = (phase: ModelSetupProgressEvent["phase"]): ModelSetupProgressEvent => ({
  operation: "install", phase, bytesDownloaded: 1.2e9, totalBytes: 2.8e9, percent: 43, messageEn: "", messageFr: "",
});

const PHASES: Record<string, ModelSetupProgressEvent | undefined> = {
  checking: progress("checking"), downloading: progress("downloading"), "first-downloading": progress("downloading"),
  verifying: progress("verifying"), failed: progress("error"),
};

export function arrange(state: string | null): void {
  const { app } = getState();
  if (!app) return;
  const first = state?.startsWith("first") ?? false;
  const ready = state === null || state === "first" || state === "empty" || state === "offline";
  update((s) => ({
    ...s,
    link: state === "offline" ? "off" : s.link,
    modelProgress: state ? (PHASES[state] ?? null) : null,
    app: {
      ...app,
      settings: { ...app.settings, onboarded: !first },
      sessions: state === "empty" || first ? [] : app.sessions,
      grants: state === "empty" || first ? [] : app.grants,
      model: { ...app.model, ready, installedModelPresent: ready || state === "broken" || state === "full", runtimePresent: state !== "broken", totalRamGb: state?.endsWith("weak") ? 3.8 : app.model.totalRamGb, freeDiskGb: state === "full" ? 0.2 : state?.endsWith("tight") ? 1.4 : app.model.freeDiskGb },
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
