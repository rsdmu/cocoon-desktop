import { useCallback, useEffect, useRef, useState } from "react";
import type { WordStatus } from "@cocoon/shared";
import { client, useDevices } from "../../client/store.js";
import { useWhy } from "./useAct.js";

export type WordPlace = "unsupported" | "missing" | "off" | "untrusted" | "ready" | "on";

/** The one thing to say about Word now. */
export function placeOf(status: WordStatus): WordPlace {
  if (!status.platformSupported) return "unsupported";
  if (status.connected) return "on";
  if (!status.wordInstalled) return "missing";
  if (!status.addinInstalled || status.certificate === "missing") return "off";
  if (status.certificate !== "trusted") return "untrusted";
  return "ready";
}

/** No event says that Word changed: it is read again when the person comes back, and often while the pane is awaited. */
export function useWord() {
  const why = useWhy();
  const whyNow = useRef(why);
  whyNow.current = why;
  const [status, setStatus] = useState<WordStatus | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const turn = useRef(0);

  const look = useCallback(async () => {
    const mine = (turn.current += 1);
    try {
      const next = await client().word();
      if (mine !== turn.current) return;
      setStatus(next);
      setWrong(null);
    } catch (error) {
      if (mine === turn.current) setWrong(whyNow.current(error));
    }
  }, []);

  /** An answer of install or remove: a slower look started before must not undo it. */
  const put = useCallback((next: WordStatus) => {
    turn.current += 1;
    setStatus(next);
    setWrong(null);
  }, []);

  const panes = useDevices().filter((one) => one.kind === "word").map((one) => `${one.id}:${one.status}`).join();
  useEffect(() => {
    void look();
  }, [look, panes]);
  useEffect(() => {
    const back = () => void look();
    window.addEventListener("focus", back);
    return () => {
      window.removeEventListener("focus", back);
      turn.current += 1;
    };
  }, [look]);
  const awaited = status !== null && placeOf(status) === "ready";
  useEffect(() => {
    if (!awaited) return;
    const timer = setInterval(() => void look(), 3000);
    return () => clearInterval(timer);
  }, [awaited, look]);

  return { status, wrong, look, put };
}
