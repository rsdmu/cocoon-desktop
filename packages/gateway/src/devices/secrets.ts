import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { GatewayError } from "../ports.js";

/** Keys, tokens and what a caller may send in their place. Only a SHA-256 is ever kept. */

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;

export const newSecret = (): string => randomBytes(32).toString("base64url");
export const sha256 = (value: string): Buffer => createHash("sha256").update(value).digest();
const isSecret = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 128;
export const isId = (value: unknown): value is string => typeof value === "string" && /^[\w-]{1,80}$/.test(value);

/** Constant time, whatever the caller sent. */
export const matches = (hash: Buffer, secret: unknown): boolean => isSecret(secret) && timingSafeEqual(hash, sha256(secret));

/** A name is shown beside a yes button: no line breaks, no hidden or reversed characters. */
export function cleanName(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const plain = value.slice(0, 400).replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
  return [...plain].slice(0, 60).join("").trim() || fallback;
}

export const requestEnded = (): GatewayError =>
  new GatewayError("not_found", {
    en: "This request has ended. Start again from the device.",
    fr: "Cette demande est close. Recommencez à partir de l’appareil.",
  });
