import type { Bilingual } from "@cocoon/shared";
import type { ErrorCode } from "@cocoon/shared";
import { GatewayError } from "../ports.js";

export const say = (en: string, fr: string): Bilingual => ({ en, fr });

export const fail = (code: ErrorCode, en: string, fr: string): GatewayError => new GatewayError(code, { en, fr });

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
