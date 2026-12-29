import { cleanName, isText, mapOf, maybe, readUpload, text } from "../body.js";
import { badRequest } from "../errors.js";
import { Reply, admin, noContent, type Context, type Route } from "../router.js";
import type { RecordingsPort } from "../../ports.js";
import { partOf, voiceOf } from "./voice.js";

/** Ten seconds are 320 KB; this leaves room for a slow thread. */
const PART_BYTES = 512 * 1024;
const TITLE = 200;
const NAME = 100;
const NOTE = 4000;

/** Empty is allowed: it takes a name back. */
const named = (value: string, max: number): string => (value.trim() ? cleanName(value, max) : "");
const meetings = (context: Context): RecordingsPort => voiceOf(context).recordings;

function numberIn(query: URLSearchParams, key: string): number {
  const value = query.get(key) ?? "";
  if (!/^\d{1,5}(\.\d{1,3})?$/.test(value)) throw badRequest();
  return Number(value);
}

function names(value: unknown): Record<number, string> {
  const given = Object.entries(mapOf(value, 99, isText));
  if (given.some(([voice]) => !/^[1-9]\d?$/.test(voice))) throw badRequest();
  return Object.fromEntries(given.map(([voice, name]) => [voice, named(name, NAME)]));
}

export const recordingRoutes: Route[] = [
  admin("GET", "/api/sessions/:id/recordings", (context) => meetings(context).of(context.param("id"))),
  admin("POST", "/api/sessions/:id/recordings", async (context) => {
    const port = meetings(context);
    return port.begin(context.param("id"), named(text(await context.body(), "title", 2000, 0), TITLE));
  }),
  admin("GET", "/api/recordings/:id", (context) => meetings(context).get(context.param("id"))),
  admin("PATCH", "/api/recordings/:id", async (context) => {
    const port = meetings(context);
    const body = await context.body();
    const title = maybe(body, "title", () => named(text(body, "title", 2000, 0), TITLE));
    const given = maybe(body, "names", () => names(body.names));
    return port.patch(context.param("id"), { ...(title === undefined ? {} : { title }), ...(given ? { names: given } : {}) });
  }),
  admin("DELETE", "/api/recordings/:id", (context) => {
    meetings(context).remove(context.param("id"));
    return noContent;
  }),
  admin("POST", "/api/recordings/:id/sound", async (context) => {
    const port = meetings(context);
    const part = partOf(context.query);
    return port.add(context.param("id"), part, await readUpload(context.req, PART_BYTES));
  }),
  admin("GET", "/api/recordings/:id/sound", (context) => {
    const [from, to] = [numberIn(context.query, "from"), numberIn(context.query, "to")];
    if (to <= from) throw badRequest();
    return new Reply(200, undefined, { bytes: meetings(context).sound(context.param("id"), from, to), mime: "audio/wav" });
  }),
  admin("DELETE", "/api/recordings/:id/sound", (context) => meetings(context).dropSound(context.param("id"))),
  admin("GET", "/api/recordings/:id/lines", (context) => meetings(context).lines(context.param("id"), Math.floor(numberIn(context.query, "from")))),
  admin("POST", "/api/recordings/:id/typed", async (context) => {
    const port = meetings(context);
    return port.type(context.param("id"), text(await context.body(), "text", NOTE));
  }),
  ...(["pause", "resume", "finish"] as const).map((to) => admin("POST", `/api/recordings/:id/${to}`, (context) => meetings(context)[to](context.param("id")))),
];
