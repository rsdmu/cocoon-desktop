import type { Bilingual } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { wordsOf } from "./http.js";
import { Cancelled } from "./oauth.js";
import type { AuthContext, Provider, SignIn, Tokens } from "./types.js";

/** What went wrong with the account. A disconnect the provider did not confirm is no failure: the account is off. */
export interface Trouble {
  words: Bilingual;
  failed: boolean;
}

export interface SignInDesk {
  current(): SignIn | null;
  problem(): Trouble | null;
  setProblem(trouble: Trouble | null): void;
  start(scopes: string[]): Promise<void>;
  cancel(): void;
}

/** One sign-in at a time, from its opening to its end. */
export function createSignInDesk(input: {
  provider: Provider;
  context: () => AuthContext;
  openExternal: (url: string) => Promise<void>;
  /** Keeps the tokens. `stillWanted` turns false when the person cancelled meanwhile. */
  accept: (tokens: Tokens, scopes: string[], stillWanted: () => boolean) => Promise<void>;
  changed: () => void;
}): SignInDesk {
  const { auth } = input.provider;
  let flow: SignIn | null = null;
  let starting: Promise<void> | null = null;
  let problem: Trouble | null = null;
  /** Grows when a sign-in that is still starting is given up. */
  let attempts = 0;

  async function finish(which: SignIn, scopes: string[]): Promise<void> {
    const stillWanted = (): boolean => flow === which;
    let trouble: Trouble | null = null;
    try {
      await input.accept(await which.done, scopes, stillWanted);
    } catch (error) {
      trouble = error instanceof Cancelled ? null : { words: wordsOf(error), failed: true };
    }
    if (!stillWanted()) return;
    flow = null;
    problem = trouble;
    input.changed();
  }

  async function open(scopes: string[]): Promise<void> {
    const mine = attempts;
    let started: SignIn;
    try {
      started = await auth.start(input.context(), scopes);
    } catch (error) {
      // Wrong setup values stay on the page as a problem. A cut network is only said once.
      if (!(error instanceof GatewayError) || error.code !== "bad_request") throw error;
      problem = { words: error.words, failed: true };
      input.changed();
      return;
    }
    const wanted = mine === attempts;
    if (wanted) flow = started;
    else started.cancel();
    void finish(started, scopes);
    if (!wanted) return;
    input.changed();
    // A host without a window cannot open the page: its address is shown.
    if (auth.opensPage) await input.openExternal(started.url).catch(() => undefined);
  }

  return {
    current: () => flow,
    problem: () => problem,
    setProblem(trouble) {
      problem = trouble;
    },
    async start(scopes) {
      if (flow) return;
      problem = null;
      starting ??= open(scopes).finally(() => {
        starting = null;
      });
      await starting;
    },
    cancel() {
      const current = flow;
      attempts += 1;
      flow = null;
      problem = null;
      current?.cancel();
    },
  };
}
