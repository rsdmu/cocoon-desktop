import type { ChangeSet, GatewayEvent, Settings } from "@cocoon/shared";
import type { CocoonClient } from "../client/types.js";
import type { Choice, Settle, Settled } from "./proposals.js";

export interface PaneHooks {
  /** Before a message leaves: the document as it stands, and its id. */
  beforeSend: (sessionId: string) => Promise<string | null>;
  settle: (docId: string, setId: string, choice: Choice, base: Settle) => Promise<Settled>;
  onChanges: (changeSet: ChangeSet) => void;
  /** Word's language, for a person who has not chosen one in Cocoon. */
  locale: Settings["locale"];
}

/** The same client for the store and every part of the pane, with what Word adds to it. */
export function paneClient(base: CocoonClient, hooks: PaneHooks): CocoonClient {
  const tuned = (settings: Settings): Settings => (settings.onboarded ? settings : { ...settings, locale: hooks.locale });
  const own: Partial<CocoonClient> = {
    state: async () => {
      const app = await base.state();
      return { ...app, settings: tuned(app.settings) };
    },
    send: async (sessionId, input) => {
      const docId = await hooks.beforeSend(sessionId);
      return base.send(sessionId, docId && !input.docId ? { ...input, docId } : input);
    },
    settle: (docId, setId, choice) => hooks.settle(docId, setId, choice, (...args) => base.settle(...args)),
    events: (onEvent, onLink, onGap) =>
      base.events(
        (event: GatewayEvent) => {
          // Before the store has it: what was waiting until now can still be told apart.
          if (event.type === "changes") hooks.onChanges(event.changeSet);
          onEvent(event.type === "settings" ? { ...event, settings: tuned(event.settings) } : event);
        },
        onLink,
        onGap,
      ),
  };
  // A proxy and not a copy: the client may keep private fields.
  return new Proxy(base, {
    get(target, name) {
      const mine = own[name as keyof CocoonClient];
      if (mine) return mine;
      const value: unknown = Reflect.get(target, name, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
