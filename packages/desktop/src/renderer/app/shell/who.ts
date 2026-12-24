import type { ClientKind } from "@cocoon/shared";
import type { StoreState } from "../../client/state.js";
import { inWindow } from "./host.js";

const HERE = ["127.0.0.1", "localhost", "[::1]"];

/** The window has its bridge; a page of this computer is a browser; what comes by the network is a phone. */
export function kindOfPage(hostname = window.location.hostname): ClientKind {
  if (inWindow()) return "desktop";
  return HERE.includes(hostname) ? "browser" : "phone";
}

const find = (agent: string, names: Array<[RegExp, string]>) => names.find(([sign]) => sign.test(agent))?.[1];

/** « Safari, iPhone »: enough for a person to know which one it is in the list of devices. */
export function nameOfPage(agent = navigator.userAgent): string {
  const browser = find(agent, [[/Edg/, "Edge"], [/Firefox|FxiOS/, "Firefox"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]]);
  const machine = find(agent, [
    [/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Mac OS X/, "Mac"], [/Windows/, "Windows"], [/Linux/, "Linux"],
  ]);
  return [browser, machine].filter(Boolean).join(", ") || "Cocoon";
}

/** A phone comes in at once and sees nothing until someone at the computer says yes: its four digits, until then. */
export function waitingCode({ app }: StoreState): string | null {
  if (app?.me.kind !== "phone") return null;
  return app.devices.find((one) => one.id === app.me.deviceId && one.status === "waiting")?.code ?? null;
}
