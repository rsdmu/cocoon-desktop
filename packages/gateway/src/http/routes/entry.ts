import type { AppState, ClientKind, Device, HostAbilities } from "@cocoon/shared";
import { cleanName, oneOf, text, type Json } from "../body.js";
import { notAllowed, notFound } from "../errors.js";
import { open, scoped, streaming, type OpenContext, type Route } from "../router.js";
import { stateFor } from "../scope.js";
import { voiceFor } from "./voice.js";

const KINDS = ["desktop", "browser", "word", "phone"] as const;
const TRIES = 10;

const from = ({ req, door }: OpenContext, act: string): string => `${act}:${door}:${req.socket.remoteAddress ?? ""}`;

function kindAt(context: OpenContext, body: Json): ClientKind {
  const kind = oneOf(body.kind, KINDS);
  // A phone comes in by its own door, and nobody else does.
  if ((context.door === "phone") !== (kind === "phone")) throw notAllowed();
  return kind;
}

/** The picker opens in front of the person, and the app is taken away, only from the window. */
function hostFor(device: Device, abilities: HostAbilities): HostAbilities {
  if (device.kind === "desktop") return abilities;
  const { removal: _removal, ...rest } = abilities;
  return { ...rest, nativePicker: false };
}

/** How a screen comes in, and what it finds first. */
export const entryRoutes: Route[] = [
  open("POST", "/api/hello", async (context) => {
    context.limit.take(from(context, "hello"), TRIES);
    const body = await context.body();
    const kind = kindAt(context, body);
    return context.services.devices.hello(text(body, "key", 512), kind, cleanName(text(body, "name", 400), 80));
  }),
  open("POST", "/api/devices/ask", async (context) => {
    if (context.door === "phone") throw notFound();
    context.limit.take(from(context, "ask"), TRIES);
    const body = await context.body();
    const kind = kindAt(context, body);
    return context.services.devices.ask(kind, cleanName(text(body, "name", 400), 80));
  }),
  open("POST", "/api/devices/ask/:id", async (context) => {
    if (context.door === "phone") throw notFound();
    // Asked every second by each pane that waits.
    context.limit.take(from(context, "wait"), 240);
    return context.services.devices.askState(context.param("id"), text(await context.body(), "secret", 512));
  }),
  scoped("GET", "/api/state", (context) => {
    const { services, device, guard } = context;
    const voice = voiceFor(context);
    const { settings, sessions, connectors, plugins, devices, grants, system, host, version } = services;
    const state: AppState = {
      version,
      settings: settings.get(),
      sessions: sessions.list(),
      connectors: connectors.list(),
      plugins: plugins.list(),
      devices: devices.list(),
      grants: grants.list(),
      examples: system.examples(),
      model: system.model(),
      me: { deviceId: device.id, kind: device.kind, scope: device.scope },
      host: hostFor(device, host.abilities()),
      ...(voice ? { voice } : {}),
    };
    return stateFor(guard, device, state);
  }),
  scoped("GET", "/api/events", ({ hub, res, device, token }) => {
    hub.add(res, device, token);
    return streaming;
  }),
];
