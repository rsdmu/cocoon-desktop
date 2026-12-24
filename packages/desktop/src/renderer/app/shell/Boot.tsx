import { useCallback, useEffect, useState } from "react";
import { createHttpClient } from "../../client/http.js";
import { createPageSession } from "../../client/session.js";
import { getState } from "../../client/state.js";
import { startStore } from "../../client/store.js";
import { ClientError } from "../../client/types.js";
import { App } from "./App.js";
import { Door, type DoorState } from "./Door.js";
import { kindOfPage, nameOfPage, waitingCode } from "./who.js";

const AGAIN_MS = 3000;

type Step = DoorState | { kind: "in" };

/** An invented office, to work on the interface. The whole branch is cut from what is built. */
async function openMock(query: URLSearchParams): Promise<void> {
  const { startMock } = await import("../../client/mock/start.js");
  await startMock({ locale: query.get("lang") === "fr" ? "fr" : "en", theme: query.get("theme") === "dark" ? "dark" : "light" });
}

/** From an address to the app: says who this page is, fills the store, and until then shows the door. */
export function Boot() {
  const [step, setStep] = useState<Step>({ kind: "starting" });
  // Made once: it takes the one-time key out of the address.
  const [session] = useState(() => createPageSession(kindOfPage(), nameOfPage()));

  const open = useCallback(async () => {
    const query = new URLSearchParams(window.location.search);
    if (import.meta.env.DEV && query.has("mock")) {
      await openMock(query);
      return setStep({ kind: "in" });
    }
    const client = createHttpClient({
      token: session.token,
      onSignedOut: () => {
        session.forget();
        setStep({ kind: waitingCode(getState()) === null ? "signed_out" : "refused" });
      },
    });
    try {
      if ((await session.start(client)) === "out") return setStep({ kind: "signed_out" });
      await startStore(client);
      setStep({ kind: "in" });
    } catch (error) {
      if (!(error instanceof ClientError && error.code === "not_signed_in")) setStep({ kind: "off" });
    }
  }, [session]);

  useEffect(() => void open(), [open]);
  useEffect(() => {
    if (step.kind !== "off") return;
    // Cocoon may be starting: the page opens by itself as soon as it answers.
    const timer = setInterval(() => void open(), AGAIN_MS);
    return () => clearInterval(timer);
  }, [step.kind, open]);

  return step.kind === "in" ? <App /> : <Door state={step} onAgain={() => window.location.reload()} />;
}
