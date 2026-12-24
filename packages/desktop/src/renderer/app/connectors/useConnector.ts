import { useCallback, useEffect, useState } from "react";
import type { Connector, ConnectorId, ConnectorItem } from "@cocoon/shared";
import { client } from "../../client/store.js";

export type ActName = "connect" | "cancel" | "setup" | "patch" | "disconnect";

/** The acts on one connection. Every answer enters the store by itself; what failed stays here, beside the act. */
export function useConnectorActs(id: ConnectorId) {
  const [busy, setBusy] = useState<ActName | null>(null);
  const [error, setError] = useState<unknown>(null);

  const run = useCallback(async (name: ActName, act: () => Promise<Connector>): Promise<Connector | null> => {
    setBusy(name);
    setError(null);
    try {
      return await act();
    } catch (caught) {
      setError(caught);
      return null;
    } finally {
      setBusy(null);
    }
  }, []);

  return {
    busy,
    error,
    clearError: () => setError(null),
    connect: () => run("connect", () => client().connect(id)),
    cancel: () => run("cancel", () => client().cancelConnect(id)),
    setup: (values: Record<string, string>) => run("setup", () => client().setupConnector(id, values)),
    patch: (values: { readOnly?: boolean; capabilities?: Record<string, boolean> }) => run("patch", () => client().patchConnector(id, values)),
    disconnect: () => run("disconnect", () => client().disconnect(id)),
    /** The old attempt is given up first, so that a new code is really asked. */
    renew: () => run("connect", async () => {
      await client().cancelConnect(id);
      return client().connect(id);
    }),
    /** To prepare and send is another permission: the account asks for a new sign-in when it was never given. */
    allowWriting: () => run("connect", async () => {
      const next = await client().patchConnector(id, { readOnly: false });
      return next.state === "expired" ? client().connect(id) : next;
    }),
  };
}
export type ConnectorActs = ReturnType<typeof useConnectorActs>;

export type Found =
  | { phase: "idle" }
  | { phase: "searching" | "slow"; before: ConnectorItem[] }
  | { phase: "done"; items: ConnectorItem[] }
  | { phase: "failed"; error: unknown };

/** Looks in the account a moment after the last key. `query` null: nothing to look for yet. */
export function useFound(id: ConnectorId, query: string | null, kind?: string, delay = 300): { found: Found; again: () => void } {
  const [found, setFound] = useState<Found>({ phase: "idle" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (query === null) {
      setFound({ phase: "idle" });
      return;
    }
    let current = true;
    setFound((was) => ({ phase: "searching", before: was.phase === "done" ? was.items : "before" in was ? was.before : [] }));
    const slow = setTimeout(() => {
      setFound((was) => (was.phase === "searching" ? { ...was, phase: "slow" } : was));
    }, delay + 4000);
    const start = setTimeout(() => {
      client().connectorItems(id, query, kind).then(
        (items) => current && setFound({ phase: "done", items }),
        (error: unknown) => current && setFound({ phase: "failed", error }),
      ).finally(() => clearTimeout(slow));
    }, delay);
    return () => {
      current = false;
      clearTimeout(start);
      clearTimeout(slow);
    };
  }, [id, query, kind, delay, round]);
  return { found, again: () => setRound((n) => n + 1) };
}
