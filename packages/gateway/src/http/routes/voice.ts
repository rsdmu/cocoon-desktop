import type { VoiceStatus } from "@cocoon/shared";
import type { VoicePort } from "../../ports.js";
import { readUpload } from "../body.js";
import { badRequest, unsupported } from "../errors.js";
import { Reply, admin, noContent, type Context, type Route } from "../router.js";
import { isWindow } from "../scope.js";

/** One part of speech is 64 KB; this leaves room for a slow thread. */
const PART_BYTES = 256 * 1024;

type Asked = Pick<Context, "device" | "services">;

export const voiceFor = ({ device, services }: Asked): VoiceStatus | null => (isWindow(device) ? services.voice.status() : null);

export function voiceOf(asked: Asked): VoicePort {
  if (!voiceFor(asked)) throw unsupported();
  return asked.services.voice;
}

export const partOf = (query: URLSearchParams): number => {
  const part = query.get("part") ?? "";
  if (!/^\d{1,4}$/.test(part)) throw badRequest();
  return Number(part);
};

export const voiceRoutes: Route[] = [
  admin("GET", "/api/voice", (context) => voiceOf(context).status()),
  admin("DELETE", "/api/voice", (context) => voiceOf(context).remove()),
  admin("POST", "/api/voice/prepare", (context) => {
    voiceOf(context).prepare();
    return new Reply(202);
  }),
  admin("POST", "/api/voice/cancel", (context) => voiceOf(context).cancel()),
  admin("POST", "/api/voice/dictations/:id", async (context) => {
    const voice = voiceOf(context);
    const { req, query, param } = context;
    const part = partOf(query);
    return { text: await voice.dictate(param("id"), part, query.get("last") === "1", await readUpload(req, PART_BYTES)) };
  }),
  admin("DELETE", "/api/voice/dictations/:id", (context) => {
    voiceOf(context).drop(context.param("id"));
    return noContent;
  }),
];
