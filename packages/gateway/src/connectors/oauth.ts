import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Bilingual } from "@cocoon/shared";
import { GatewayError } from "../ports.js";
import { parseJson, text } from "./http.js";
import { fail, type AuthContext, type Http, type Limits, type SignIn, type Tokens } from "./types.js";

export class Cancelled extends Error {}

export class RefreshRefused extends Error {}

const TOO_LATE: Bilingual = {
  en: "Time ran out. Start again.",
  fr: "Délai écoulé. Recommencez.",
};

const declined = (name: string): GatewayError =>
  fail("not_allowed", `The access was refused on the page of ${name}. Nothing was connected.`, `L’accès a été refusé sur la page de ${name}. Rien n’a été connecté.`);

const wrongSetup = (name: string): GatewayError =>
  fail(
    "bad_request",
    `${name} does not recognize the setup values. Check them, then try again.`,
    `${name} ne reconnaît pas les valeurs de configuration. Vérifiez-les, puis réessayez.`,
  );

const tooLate = (): GatewayError => new GatewayError("not_signed_in", TOO_LATE);

function form(http: Http, url: string, fields: Record<string, string>, limits: Limits, signal?: AbortSignal) {
  return http.send(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(fields).toString(),
    timeoutMs: limits.requestMs,
    signal,
  });
}

function readTokens(answer: Record<string, unknown>, asked: string[], previous: string | null): Tokens | null {
  const accessToken = text(answer.access_token);
  if (!accessToken) return null;
  const seconds = Number(answer.expires_in);
  return {
    accessToken,
    refreshToken: text(answer.refresh_token) || previous,
    expiresAt: Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000,
    scopes: text(answer.scope) ? text(answer.scope).split(/\s+/) : asked,
  };
}

/** Waits, or stops waiting when the sign-in is cancelled. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

/** Microsoft: the person types a short code on a page; Cocoon asks until it is done. */
export async function startDeviceCode(input: {
  context: AuthContext;
  base: string;
  clientId: string;
  scopes: string[];
  isSignInPage: (url: URL) => boolean;
}): Promise<SignIn> {
  const { http, limits, name } = input.context;
  const reply = await form(http, `${input.base}/devicecode`, { client_id: input.clientId, scope: input.scopes.join(" ") }, limits);
  const answer = parseJson(reply);
  const deviceCode = text(answer.device_code);
  const code = text(answer.user_code);
  const page = text(answer.verification_uri);
  if (reply.status >= 500) throw fail("busy", `${name} is not answering. Try again in a minute.`, `${name} ne répond pas. Réessayez dans une minute.`);
  if (reply.status !== 200 || !deviceCode || !code || !URL.canParse(page) || !input.isSignInPage(new URL(page))) throw wrongSetup(name);

  const expiresAt = Date.now() + (Number(answer.expires_in) || 900) * 1000;
  const stop = new AbortController();

  const poll = async (): Promise<Tokens> => {
    let wait = Math.max(limits.minPollMs, (Number(answer.interval) || 0) * 1000);
    for (;;) {
      await pause(Math.min(wait, Math.max(0, expiresAt - Date.now())), stop.signal);
      if (stop.signal.aborted) throw new Cancelled();
      if (Date.now() >= expiresAt) throw tooLate();
      let result: Record<string, unknown>;
      try {
        result = parseJson(
          await form(
            http,
            `${input.base}/token`,
            { grant_type: "urn:ietf:params:oauth:grant-type:device_code", client_id: input.clientId, device_code: deviceCode },
            limits,
            stop.signal,
          ),
        );
      } catch {
        // A short cut of the network does not end the sign-in; its delay does.
        continue;
      }
      const tokens = readTokens(result, input.scopes, null);
      if (tokens) return tokens;
      const error = text(result.error);
      if (error === "slow_down") wait += 5_000;
      else if (error === "authorization_declined" || error === "access_denied") throw declined(name);
      else if (error === "expired_token" || error === "code_expired") throw tooLate();
      else if (error !== "authorization_pending" && error !== "") throw wrongSetup(name);
    }
  };
  return { url: page, code, expiresAt, done: poll(), cancel: () => stop.abort() };
}

const same = (a: string, b: string): boolean => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

const landing = (en: string, fr: string): string =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Cocoon</title><body><p>${en}</p><p lang="fr">${fr}</p></body></html>`;

interface Landing {
  redirectUri: string;
  /** The code of the sign-in; rejects when it was refused, too late or cancelled. */
  code: Promise<string>;
  close(): void;
}

/** An address of this computer, open for one sign-in only, that waits for the page to come back. */
async function waitForReturn(name: string, state: string, lifeMs: number, cancelled: AbortSignal): Promise<Landing> {
  let redirectUri = "";
  let settle: { resolve: (code: string) => void; reject: (error: Error) => void };
  const code = new Promise<string>((resolve, reject) => {
    settle = { resolve, reject };
  });
  const server = createServer((request, response) => {
    const say = (status: number, en: string, fr: string): void => {
      response.writeHead(status, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy": "default-src 'none'",
        "referrer-policy": "no-referrer",
        connection: "close",
      });
      response.end(landing(en, fr));
    };
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const ours = request.method === "GET" && url.pathname === "/" && `http://${request.headers.host}` === redirectUri;
    // Another page of this computer may knock here: without our state it changes nothing.
    if (!ours || !same(url.searchParams.get("state") ?? "", state)) {
      say(400, "This page is not part of the sign-in.", "Cette page ne fait pas partie de la connexion.");
      return;
    }
    const given = url.searchParams.get("code");
    if (given) {
      say(200, "You can close this page and return to Cocoon.", "Vous pouvez fermer cette page et revenir à Cocoon.");
      settle.resolve(given);
    } else {
      say(200, "The access was refused. You can close this page.", "L’accès a été refusé. Vous pouvez fermer cette page.");
      settle.reject(declined(name));
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const timer = setTimeout(() => settle.reject(tooLate()), lifeMs);
  cancelled.addEventListener("abort", () => settle.reject(new Cancelled()), { once: true });
  return {
    redirectUri,
    code,
    close() {
      clearTimeout(timer);
      server.close();
      server.closeIdleConnections();
    },
  };
}

/** Google: the page answers to an address of this computer. */
export async function startLoopback(input: {
  context: AuthContext;
  authUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  scopes: string[];
}): Promise<SignIn> {
  const { http, limits, name } = input.context;
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(24).toString("base64url");
  const stop = new AbortController();
  const expiresAt = Date.now() + limits.signInMs;
  const back = await waitForReturn(name, state, limits.signInMs, stop.signal);

  const exchange = async (): Promise<Tokens> => {
    try {
      const fields = {
        grant_type: "authorization_code",
        code: await back.code,
        code_verifier: verifier,
        client_id: input.clientId,
        client_secret: input.clientSecret,
        redirect_uri: back.redirectUri,
      };
      const tokens = readTokens(parseJson(await form(http, input.tokenUrl, fields, limits, stop.signal)), input.scopes, null);
      if (!tokens) throw wrongSetup(name);
      return tokens;
    } catch (error) {
      throw stop.signal.aborted ? new Cancelled() : error;
    } finally {
      back.close();
    }
  };

  const url = new URL(input.authUrl);
  url.search = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: back.redirectUri,
    response_type: "code",
    scope: input.scopes.join(" "),
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
    access_type: "offline",
    // Without it Google gives no lasting token the second time.
    prompt: "consent",
  }).toString();
  return { url: url.toString(), expiresAt, done: exchange(), cancel: () => stop.abort() };
}

export async function refreshTokens(input: {
  context: AuthContext;
  tokenUrl: string;
  fields: Record<string, string>;
  tokens: Tokens;
}): Promise<Tokens> {
  const { http, limits, name } = input.context;
  const { refreshToken, scopes } = input.tokens;
  if (!refreshToken) throw new RefreshRefused();
  const reply = await form(http, input.tokenUrl, { ...input.fields, grant_type: "refresh_token", refresh_token: refreshToken }, limits);
  if (reply.status === 429 || reply.status >= 500) {
    throw fail("busy", `${name} is not answering. Try again in a minute.`, `${name} ne répond pas. Réessayez dans une minute.`);
  }
  const tokens = readTokens(parseJson(reply), scopes, refreshToken);
  if (!tokens) throw new RefreshRefused();
  return tokens;
}

/** True when Google confirmed that the access is closed. */
export async function revokeToken({ http, limits }: AuthContext, url: string, token: string): Promise<boolean> {
  try {
    return (await form(http, url, { token }, limits)).status === 200;
  } catch {
    return false;
  }
}
