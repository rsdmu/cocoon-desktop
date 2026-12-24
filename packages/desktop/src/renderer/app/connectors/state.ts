import type { Bilingual, Connector, ConnectorId, ConnectorItem, ConnectorState } from "@cocoon/shared";
import { ClientError } from "../../client/types.js";
import type { IconName, T } from "@cocoon/kit";
import type { ConnectorKey } from "../../i18n/connectors.js";

type Say = (both: Bilingual) => string;
export type Words = T<ConnectorKey>;

/** « Web pages » is a plain name to translate; the two others are brands. */
export function nameOf(connector: Pick<Connector, "id" | "name">, t: Words): string {
  return connector.id === "browser" ? t("browserName") : connector.name;
}

export const lineOf: Record<ConnectorId, ConnectorKey> = {
  google_workspace: "accountLine",
  microsoft_365: "accountLine",
  browser: "browserLine",
};

export const itemIcon: Record<ConnectorItem["kind"], IconName> = { email: "email", file: "file", event: "history", page: "globe" };
export const itemKind: Record<ConnectorItem["kind"], ConnectorKey> = { email: "kindEmail", file: "kindFile", event: "kindEvent", page: "page" };

/** What needs the person, in place of the switch of its row. */
export const actOf: Partial<Record<ConnectorState, ConnectorKey>> = { signing_in: "resume", expired: "signInAgain", failed: "tryAgain" };

export interface Trouble {
  title: string;
  line: string;
}

export function troubleOf(error: unknown, t: Words, say: Say): Trouble {
  if (error instanceof ClientError) {
    if (error.code === "offline") return { title: t("offlineTitle"), line: say(error.words) };
    return { title: t("wrongTitle"), line: say(error.words) };
  }
  return { title: t("wrongTitle"), line: t("wrongLine") };
}

/** Only a real web page is opened, whatever the answer held. */
export function openPage(url: string): void {
  if (hostOf(url)) window.open(url, "_blank", "noopener,noreferrer");
}

export function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.host : null;
  } catch {
    return null;
  }
}

/** « quebec.ca/a » becomes « https://quebec.ca/a »; anything that is not a web address is null. */
export function addressOf(typed: string): string | null {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return null;
  const whole = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(whole);
    const web = url.protocol === "https:" || url.protocol === "http:";
    return web && /[^.]\.[^.]/.test(url.hostname) && !url.username ? url.href : null;
  } catch {
    return null;
  }
}

/** Ready to paste in a mail: what is needed, why, and where it goes. Never a value. */
export function administratorText(connector: Connector, t: Words, say: Say): string {
  const fields = (connector.setup ?? []).map((field) => `- ${say(field.label)}: ${say(field.help)}`);
  const uses = connector.capabilities.map((one) => `- ${say(one.label)}${one.access === "write" ? ` ${t("adminAsks")}` : ""}`);
  const parts = [t("adminHello"), t("adminWant", { name: nameOf(connector, t) }), fields.join("\n")];
  if (uses.length) parts.push(`${t("adminUses")}\n${uses.join("\n")}`);
  if (connector.hosts.length) parts.push(`${t("adminReach")}\n${connector.hosts.map((host) => `- ${host}`).join("\n")}`);
  return [...parts, t("adminThanks")].join("\n\n");
}
