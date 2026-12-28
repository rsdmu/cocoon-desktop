import type { Connector, EmailContent } from "@cocoon/shared";
import { bodyFor } from "../../copy.js";

const ADDRESS = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\.]+(\.[^\s@<>(),;:"[\]\\.]+)+$/;

export const addressOf = (entry: string): string => (/<([^<>]*)>\s*$/.exec(entry)?.[1] ?? entry).trim();
export const nameOf = (entry: string): string => {
  const name = /^(.*?)<[^<>]*>\s*$/.exec(entry)?.[1].trim().replace(/^"(.*)"$/, "$1");
  return name || addressOf(entry);
};
export const isAddress = (entry: string): boolean => {
  const address = addressOf(entry);
  return address.length <= 254 && ADDRESS.test(address) && !/[\r\n]/.test(entry);
};

/** Cuts « Anne <a@x.ca>; "Roy, Luc" <l@x.ca>, m@x.ca » where a person means it, not inside quotes. */
export function splitAddresses(text: string): string[] {
  const parts: string[] = [];
  let part = "";
  let quoted = false;
  let angled = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    if (!quoted && c === "<") angled = true;
    if (c === ">") angled = false;
    if (/[\r\n\t]/.test(c) || (!quoted && !angled && (c === "," || c === ";"))) {
      parts.push(part);
      part = "";
      quoted = angled = false;
    } else part += c;
  }
  parts.push(part);
  // « a@x.ca b@x.ca »: only spaces between whole addresses.
  return parts.map((p) => p.trim()).filter(Boolean).flatMap((p) => (p.includes(" ") && p.split(/\s+/).every(isAddress) ? p.split(/\s+/) : [p]));
}

export function addAddresses(list: readonly string[], text: string): { list: string[]; added: string[]; wrong: string[]; twice: string[] } {
  const next = [...list];
  const added: string[] = [], wrong: string[] = [], twice: string[] = [];
  for (const entry of splitAddresses(text)) {
    if (!isAddress(entry)) wrong.push(entry);
    else if (next.some((one) => addressOf(one).toLowerCase() === addressOf(entry).toLowerCase())) twice.push(entry);
    else {
      next.push(entry);
      added.push(entry);
    }
  }
  return { list: next, added, wrong, twice };
}

/** The account that may send, if one is signed in and sending is allowed. */
export function senderOf(connectors: readonly Connector[]): Connector | null {
  return connectors.find((c) => c.state === "on" && !c.readOnly && c.capabilities.some((one) => one.access === "write" && one.enabled && /mail|send/i.test(one.id))) ?? null;
}

export const hasWords = (email: EmailContent): boolean => bodyFor(email.blocks).text.trim() !== "";
