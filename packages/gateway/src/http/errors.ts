import type { ApiError, ErrorCode } from "@cocoon/shared";
import { diskFull, GatewayError, isDiskFull } from "../ports.js";

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  not_signed_in: 401,
  not_allowed: 403,
  not_found: 404,
  stale: 409,
  too_large: 413,
  busy: 429,
  model_missing: 503,
  model_failed: 502,
  unsupported: 501,
  connector_off: 409,
  offline: 503,
  internal: 500,
};

/** An error of the transport itself, when the usual status of its code does not say enough. */
export class HttpError extends GatewayError {
  constructor(
    code: ErrorCode,
    words: { en: string; fr: string },
    readonly status: number,
    readonly headers: Record<string, string> = {},
  ) {
    super(code, words);
  }
}

export const badRequest = (): GatewayError =>
  new GatewayError("bad_request", {
    en: "Could not read this request. Reload the page.",
    fr: "Demande illisible. Rechargez la page.",
  });

export const notFound = (): GatewayError =>
  new GatewayError("not_found", { en: "This is gone.", fr: "Cet élément n’existe plus." });

export const notAllowed = (): GatewayError =>
  new GatewayError("not_allowed", {
    en: "Do this on the computer.",
    fr: "Faites-le sur l’ordinateur.",
  });

export const notSignedIn = (): GatewayError =>
  new GatewayError("not_signed_in", {
    en: "Open this page again from Cocoon.",
    fr: "Rouvrez cette page à partir de Cocoon.",
  });

export const tooLarge = (): GatewayError =>
  new GatewayError("too_large", { en: "Too large for Cocoon.", fr: "Trop volumineux pour Cocoon." });

export const unsupported = (): GatewayError =>
  new GatewayError("unsupported", {
    en: "Do this in the Cocoon window.",
    fr: "Faites-le dans la fenêtre de Cocoon.",
  });

const internal: ApiError = {
  error: {
    code: "internal",
    message: {
      en: "Cocoon stopped on an error. Your documents are safe. Try again.",
      fr: "Erreur dans Cocoon. Vos documents sont intacts. Réessayez.",
    },
  },
};

/** What the client gets. An unknown error says nothing of its cause: it could hold a path or a stack. */
export function describeError(cause: unknown): { status: number; headers: Record<string, string>; body: ApiError; known: boolean } {
  const error = isDiskFull(cause) ? diskFull() : cause;
  if (!(error instanceof GatewayError)) return { status: 500, headers: {}, body: internal, known: false };
  const body: ApiError = { error: { code: error.code, message: { en: error.words.en, fr: error.words.fr } } };
  if (error.doc) body.error.doc = error.doc;
  const http = error instanceof HttpError ? error : null;
  return { status: http?.status ?? STATUS[error.code] ?? 500, headers: http?.headers ?? {}, body, known: true };
}
