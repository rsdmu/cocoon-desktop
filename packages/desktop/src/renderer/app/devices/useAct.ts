import { useCallback, useEffect, useRef, useState } from "react";
import { ClientError } from "../../client/types.js";
import { useSay, useT } from "../../i18n/index.js";
import { devicesWords } from "../../i18n/devices.js";

/** The words of a failure, ready to be shown. */
export function useWhy(): (error: unknown) => string {
  const say = useSay();
  const t = useT(devicesWords);
  return (error) => (error instanceof ClientError ? say(error.words) : t("failed"));
}

/** One act at a time: `busy` names it, `wrong` says why it failed. */
export function useAct(): {
  busy: string | null;
  wrong: string | null;
  clear: () => void;
  run: <R>(name: string, act: () => Promise<R>) => Promise<R | undefined>;
} {
  const why = useWhy();
  const [busy, setBusy] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const running = useRef(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const run = async <R,>(name: string, act: () => Promise<R>): Promise<R | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(name);
    setWrong(null);
    try {
      return await act();
    } catch (error) {
      if (here.current) setWrong(why(error));
      return undefined;
    } finally {
      running.current = false;
      if (here.current) setBusy(null);
    }
  };
  return { busy, wrong, clear: useCallback(() => setWrong(null), []), run };
}
