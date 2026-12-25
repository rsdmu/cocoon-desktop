import type { ConnectorId } from "@cocoon/shared";
import { flag, id, isFlag, isText, isTextOrFlag, mapOf, maybe, oneOf } from "../body.js";
import { notFound } from "../errors.js";
import { admin, noContent, type OpenContext, type Route } from "../router.js";
import { absolutePath } from "./docs.js";

const CONNECTORS: readonly ConnectorId[] = ["google_workspace", "microsoft_365", "browser"];

const connector = ({ param }: Pick<OpenContext, "param">): ConnectorId => {
  const found = CONNECTORS.find((known) => known === param("id"));
  if (!found) throw notFound();
  return found;
};

/** What Cocoon is linked to: accounts, plugins, other screens. All decided at the computer. */
export const linkRoutes: Route[] = [
  admin("GET", "/api/connectors", ({ services }) => services.connectors.list()),
  admin("PUT", "/api/connectors/:id/setup", async (context) =>
    context.services.connectors.setup(connector(context), mapOf((await context.body()).values, 20, isText)),
  ),
  admin("POST", "/api/connectors/:id/connect", (context) => context.services.connectors.connect(connector(context))),
  admin("POST", "/api/connectors/:id/cancel", (context) => context.services.connectors.cancel(connector(context))),
  admin("POST", "/api/connectors/:id/disconnect", (context) => context.services.connectors.disconnect(connector(context))),
  admin("PATCH", "/api/connectors/:id", async (context) => {
    const from = await context.body();
    const readOnly = maybe(from, "readOnly", () => flag(from, "readOnly"));
    const capabilities = maybe(from, "capabilities", () => mapOf(from.capabilities, 50, isFlag));
    return context.services.connectors.patch(connector(context), {
      ...(readOnly === undefined ? {} : { readOnly }),
      ...(capabilities === undefined ? {} : { capabilities }),
    });
  }),
  admin("GET", "/api/connectors/:id/items", (context) => {
    const kind = context.query.get("kind");
    return context.services.connectors.items(
      connector(context),
      (context.query.get("q") ?? "").slice(0, 500),
      kind ? oneOf(kind, ["email", "file", "event", "page"]) : undefined,
    );
  }),

  admin("GET", "/api/plugins", ({ services }) => services.plugins.list()),
  admin("POST", "/api/plugins", async ({ services, body }) => {
    const from = await body();
    return services.plugins.install(from.uploadId === undefined ? { path: absolutePath(from) } : { uploadId: id(from.uploadId) });
  }),
  admin("POST", "/api/plugins/:id/accept", ({ services, param }) => services.plugins.accept(param("id"))),
  admin("PATCH", "/api/plugins/:id", async ({ services, param, body }) => {
    const from = await body();
    const enabled = maybe(from, "enabled", () => flag(from, "enabled"));
    const settings = maybe(from, "settings", () => mapOf(from.settings, 100, isTextOrFlag));
    const tools = maybe(from, "tools", () => mapOf(from.tools, 500, isFlag));
    return services.plugins.patch(param("id"), {
      ...(enabled === undefined ? {} : { enabled }),
      ...(settings === undefined ? {} : { settings }),
      ...(tools === undefined ? {} : { tools }),
    });
  }),
  admin("DELETE", "/api/plugins/:id", async ({ services, param }) => {
    await services.plugins.remove(param("id"));
    return noContent;
  }),

  admin("GET", "/api/devices", ({ services }) => services.devices.list()),
  admin("POST", "/api/devices/pair", async ({ services, guard, body }) => {
    const from = await body();
    const sessionId = id(from.sessionId);
    services.sessions.get(sessionId);
    const docId = from.docId === undefined || from.docId === null ? null : id(from.docId);
    if (docId) guard.doc(docId);
    return services.devices.pair(sessionId, docId);
  }),
  admin("DELETE", "/api/devices/pair", ({ services }) => {
    services.devices.endPairing();
    return noContent;
  }),
  admin("POST", "/api/devices/:id/decide", async ({ services, param, body }) =>
    services.devices.decide(param("id"), flag(await body(), "approved")),
  ),
  admin("DELETE", "/api/devices/:id", ({ services, hub, param }) => {
    services.devices.revoke(param("id"));
    hub.drop(param("id"));
    return noContent;
  }),

  admin("GET", "/api/word", ({ services }) => services.word.status()),
  admin("POST", "/api/word/install", async ({ services, body }) => services.word.install(flag(await body(), "trustCertificate"))),
  admin("POST", "/api/word/remove", ({ services }) => services.word.remove()),
];
