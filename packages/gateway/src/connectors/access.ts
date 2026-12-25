import type { Bilingual, ConnectorState } from "@cocoon/shared";
import type { Trouble } from "./signIn.js";
import type { ConnectorRecord } from "./store.js";
import type { CapabilitySpec, Provider, Tokens } from "./types.js";

/** What an account may do, from what the person chose and what the provider gave. No side effect here. */

export const signInAgain = (name: string): Bilingual => ({
  en: `${name} closed the access. Sign in again to go on.`,
  fr: `${name} a fermé l’accès. Connectez-vous de nouveau pour continuer.`,
});
const moreAccess = (name: string): Bilingual => ({
  en: `Sign in again: ${name} must give the access you just turned on.`,
  fr: `Connectez-vous de nouveau : ${name} doit donner l’accès que vous venez d’activer.`,
});

export const isOn = (spec: CapabilitySpec, at: ConnectorRecord): boolean =>
  !at.turnedOff.includes(spec.id) && (spec.access === "read" || !at.readOnly);

const bare = (scope: string): string => scope.replace(/^https:\/\/graph\.microsoft\.com\//i, "").toLowerCase();

export function isGranted(spec: CapabilitySpec, tokens: Tokens): boolean {
  const given = new Set(tokens.scopes.map(bare));
  return [spec.scope, ...(spec.coveredBy ?? [])].some((scope) => given.has(bare(scope)));
}

/** Only what is on is asked for: turning something on later needs a new sign-in. */
export const scopesFor = (provider: Provider, at: ConnectorRecord): string[] => [
  ...provider.auth.baseScopes,
  ...provider.capabilities.filter((spec) => isOn(spec, at)).map((spec) => spec.scope),
];

export const isReady = (provider: Provider, at: ConnectorRecord): boolean =>
  provider.setup.every((field) => !field.required || Boolean(at.setup[field.key]));

export function statusOf(
  provider: Provider,
  at: ConnectorRecord,
  now: { signingIn: boolean; problem: Trouble | null },
): { state: ConnectorState; error?: Bilingual } {
  const problem = now.problem?.words;
  if (now.signingIn) return { state: "signing_in" };
  if (!isReady(provider, at)) return { state: "needs_setup" };
  if (at.tokens) {
    const { tokens } = at;
    const lacking = provider.capabilities.some((spec) => isOn(spec, at) && !isGranted(spec, tokens));
    if (lacking) return { state: "expired", error: problem ?? moreAccess(provider.name) };
    return { state: "on", ...(problem ? { error: problem } : {}) };
  }
  if (at.signInEnded) return { state: "expired", error: problem ?? signInAgain(provider.name) };
  return { state: now.problem?.failed ? "failed" : "off", ...(problem ? { error: problem } : {}) };
}

