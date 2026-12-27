import type { SessionDetail } from "@cocoon/shared";
import { client } from "../../../client/store.js";
import { draftKey, readDraft } from "./drafts.js";

/** The conversation that begins on home, with the memory or without it, as was chosen there. */
export const beginSession = (): Promise<SessionDetail> =>
  readDraft(draftKey(null)).noMemory ? client().createSession(undefined, { memory: false }) : client().createSession();
