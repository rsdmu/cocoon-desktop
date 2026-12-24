import { askToJoin, type PageSession } from "../client/session.js";
import { ClientError, type CocoonClient } from "../client/types.js";

export type SignIn =
  | { step: "connecting" }
  /** Cocoon did not answer. It is asked again by itself. */
  | { step: "closed" }
  | { step: "code"; code: string }
  | { step: "refused" }
  | { step: "in" };

export interface SignInDeps {
  client: Pick<CocoonClient, "state" | "ask" | "askState">;
  session: Pick<PageSession, "token" | "keep" | "forget">;
  /** Between two questions about the code. */
  everyMs?: number;
  /** Before Cocoon is asked again when it does not answer. */
  retryMs?: number;
}

const codeOf = (error: unknown) => (error instanceof ClientError ? error.code : "offline");

/** Runs until the pane is signed in, refused, or stopped by what it gives back. */
export function signIn({ client, session, everyMs, retryMs = 3000 }: SignInDeps, tell: (state: SignIn) => void): () => void {
  const leaving = new AbortController();
  const { signal } = leaving;
  const say = (state: SignIn) => {
    if (!signal.aborted) tell(state);
  };

  async function enter(): Promise<SignIn> {
    if (session.token()) {
      try {
        await client.state();
        return { step: "in" };
      } catch (error) {
        if (codeOf(error) !== "not_signed_in") throw error;
        session.forget();
      }
    }
    const hello = await askToJoin(client as CocoonClient, { kind: "word", name: "Microsoft Word", onCode: (code) => say({ step: "code", code }), signal, everyMs });
    if (!hello) return { step: "refused" };
    session.keep(hello);
    return { step: "in" };
  }

  void (async () => {
    while (!signal.aborted) {
      try {
        return say(await enter());
      } catch (error) {
        // The code lapsed before an answer: a new one is asked at once.
        if (codeOf(error) === "not_found") continue;
        say({ step: "closed" });
        await new Promise((done) => setTimeout(done, retryMs));
      }
    }
  })();
  return () => leaving.abort();
}
