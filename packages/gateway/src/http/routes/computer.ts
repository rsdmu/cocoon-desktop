import { homedir } from "node:os";
import path from "node:path";
import { DEFAULT_SETTINGS, type RemovalResult, type Settings } from "@cocoon/shared";
import { flag, id, list, maybe, oneOf, text } from "../body.js";
import { badRequest, unsupported } from "../errors.js";
import { Reply, admin, noContent, scoped, type Route } from "../router.js";
import { settingsFor } from "../scope.js";
import { absolutePath } from "./docs.js";

const kindOf = (value: unknown): "file" | "directory" => (oneOf(value, ["file", "folder", "directory"]) === "file" ? "file" : "directory");

const settingKey = (value: unknown): string => {
  if (typeof value !== "string" || !Object.hasOwn(DEFAULT_SETTINGS, value)) throw badRequest();
  return value;
};

/** What belongs to this computer: its files, its settings, its assistant, its version. */
export const computerRoutes: Route[] = [
  admin("GET", "/api/grants", ({ services }) => services.grants.list()),
  admin("POST", "/api/grants", async ({ services, device, body }) => {
    const kind = oneOf((await body()).kind, ["file", "folder"]);
    const { host, grants } = services;
    if (device.kind !== "desktop" || !host.abilities().nativePicker) throw unsupported();
    const picked = await host.pick(kind);
    for (const chosen of picked) grants.grant(chosen, kindOf(kind));
    return { grants: grants.list(), picked };
  }),
  admin("POST", "/api/grants/path", async ({ services, body }) => {
    const from = await body();
    const typed = text(from, "path", 4096).trim();
    const full = /^~(?=$|[/\\])/.test(typed) ? path.join(homedir(), typed.slice(1)) : typed;
    return services.grants.grant(absolutePath({ path: full }), kindOf(from.kind));
  }),
  admin("DELETE", "/api/grants/:id", ({ services, param }) => {
    services.grants.revoke(param("id"));
    return noContent;
  }),
  admin("POST", "/api/reveal", async ({ services, body }) => {
    const wanted = absolutePath(await body());
    if (!services.host.abilities().reveal) throw unsupported();
    await services.host.reveal(services.grants.assert(wanted, "read"));
    return noContent;
  }),
  admin("POST", "/api/app/remove", async ({ services, device, body }): Promise<RemovalResult> => {
    const { host, sessions } = services;
    const choices = host.abilities().removal ?? [];
    if (device.kind !== "desktop" || !choices.length) throw unsupported();
    const content = oneOf((await body()).content, choices);
    if (sessions.list().some((session) => session.running)) return { ok: false, why: "busy" };
    return host.remove(content).then((): RemovalResult => ({ ok: true }), () => ({ ok: false, why: "failed" }));
  }),
  admin("GET", "/api/replaced", ({ services }) => services.files.copies()),
  admin("DELETE", "/api/replaced", ({ services }) => services.files.deleteCopies()),

  scoped("GET", "/api/settings", ({ services, guard }) => settingsFor(guard, services.settings.get())),
  admin("PATCH", "/api/settings", async ({ services, body }) => {
    const from = await body();
    for (const key of Object.keys(from)) settingKey(key);
    // `settings.patch` checks each value.
    return services.settings.patch(from as Partial<Settings>);
  }),
  admin("POST", "/api/settings/reset", async ({ services, body }) => {
    const from = await body();
    return services.settings.reset(maybe(from, "keys", () => list(from.keys, 100).map(settingKey)));
  }),

  scoped("GET", "/api/model", ({ services }) => services.system.model()),
  admin("POST", "/api/model/prepare", async ({ services, body }) => {
    const from = await body();
    services.system.prepareModel(maybe(from, "upgrade", () => flag(from, "upgrade")) ?? false);
    return new Reply(202);
  }),
  admin("POST", "/api/model/cancel", ({ services }) => services.system.cancelModel()),
  admin("POST", "/api/model/rollback", ({ services }) => services.system.rollbackModel()),
  admin("GET", "/api/diagnostics", ({ services }) => services.system.diagnostics()),
  admin("GET", "/api/licences", ({ services }) => ({ text: services.system.licences() })),
  admin("GET", "/api/updates", ({ services }) => services.system.updates()),
  admin("POST", "/api/updates/check", async ({ services, body }) => services.system.checkUpdate(id((await body()).uploadId))),
  admin("POST", "/api/updates/rollback", ({ services }) => services.system.rollbackUpdate()),
];
