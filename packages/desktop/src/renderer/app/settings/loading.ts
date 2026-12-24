import { useCallback, useEffect, useState } from "react";

export type Loaded<R> = { state: "wait" } | { state: "failed" } | { state: "ready"; value: R };

/** Reads once when it is shown; `again` reads anew, `put` keeps an answer that came another way. */
export function useLoaded<R>(read: () => Promise<R>): [Loaded<R>, { again: () => void; put: (value: R) => void }] {
  const [loaded, setLoaded] = useState<Loaded<R>>({ state: "wait" });
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let here = true;
    setLoaded({ state: "wait" });
    read().then(
      (value) => here && setLoaded({ state: "ready", value }),
      () => here && setLoaded({ state: "failed" }),
    );
    return () => {
      here = false;
    };
    // `read` is written in place by the callers: only `again` starts it anew.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  const put = useCallback((value: R) => setLoaded({ state: "ready", value }), []);
  return [loaded, { again, put }];
}
