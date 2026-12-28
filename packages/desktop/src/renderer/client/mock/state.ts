import { DEFAULT_SETTINGS, type AppState, type LocaleCode, type MemoryLine, type Settings } from "@cocoon/shared";
import { makeCtx, type Ctx } from "./fixtures/make.js";
import * as places from "./fixtures/places.js";
import { summaryOfSession, talk, type Talk } from "./fixtures/talk.js";

export type MockKind = "full" | "empty" | "offline" | "no_model";

export interface Fixtures extends Talk {
  ctx: Ctx;
  app: AppState;
  memory: MemoryLine[];
}

/** The whole invented office, for the mock client and for tests. A new copy at each call. */
export function fixtures(locale: LocaleCode = "en", kind: MockKind = "full", settings: Partial<Settings> = {}): Fixtures {
  const ctx = makeCtx(locale);
  const bare = kind === "empty";
  const held: Talk = bare ? { details: [], docs: [], changeSets: [] } : talk(ctx);
  const window = places.devices(ctx)[0];
  return {
    ctx, ...held,
    memory: bare ? [] : places.memory(ctx),
    app: {
      version: "0.2.0",
      settings: {
        ...DEFAULT_SETTINGS, locale, saveFolder: "/Users/nadia/Documents/Cocoon", onboarded: !bare,
        letterhead: bare ? { name: "", signature: "" } : { name: "Bibliothèque Claire-Fontaine", signature: "Nadia Tremblay-Roy" },
        terminology: bare ? [] : [{ use: ctx.t("member", "personne abonnée"), insteadOf: ctx.t("customer", "client") }],
        ...settings,
      },
      sessions: held.details.map(summaryOfSession),
      connectors: bare ? places.connectors(ctx).map(({ account: _a, signIn: _s, lastUsedAt: _l, ...one }) => ({ ...one, state: one.id === "microsoft_365" ? "needs_setup" : "off", setup: one.setup?.map((field) => ({ ...field, filled: false })) })) : places.connectors(ctx),
      plugins: bare ? places.plugins(ctx).filter((one) => one.source === "bundled") : places.plugins(ctx),
      devices: bare ? [window] : places.devices(ctx),
      grants: bare ? [] : places.grants(ctx),
      examples: places.examples,
      model: places.model(kind !== "no_model"),
      me: { deviceId: window.id, kind: "desktop", scope: window.scope },
      host: places.host,
    },
  };
}
