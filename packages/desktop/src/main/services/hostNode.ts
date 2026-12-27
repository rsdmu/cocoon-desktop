import { spawn } from "node:child_process";
import { GatewayError, type HostPort } from "@cocoon/gateway";

/** Starts a program that goes on by itself, also after Cocoon. No shell reads its arguments. */
export function startApart(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "ignore", detached: true });
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}

/** Hands an address to the system's own browser: one argument, never read as a command. */
export function openInBrowser(url: string): Promise<void> {
  const [command, args] =
    process.platform === "darwin"
      ? ["/usr/bin/open", [url]]
      : process.platform === "win32"
        ? ["rundll32.exe", ["url.dll,FileProtocolHandler", url]]
        : ["xdg-open", [url]];
  return startApart(command, args);
}

/** The only addresses that may leave: https, without a name or a password inside. */
export function safeExternal(url: string): string {
  let parsed: URL | null = null;
  try {
    parsed = new URL(url);
  } catch {
    parsed = null;
  }
  if (!parsed || parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new GatewayError("not_allowed", {
      en: "Cocoon only opens secure addresses (https).",
      fr: "Cocoon n’ouvre que des adresses sécurisées (https).",
    });
  }
  return parsed.href;
}

function unsupported(): never {
  throw new GatewayError("unsupported", {
    en: "Do this in the Cocoon window.",
    fr: "Faites-le dans la fenêtre de Cocoon.",
  });
}

/** Cocoon in a browser: the page has its own file picker and prints by itself. */
export function createNodeHost(open: (url: string) => Promise<void> = openInBrowser): HostPort {
  return {
    abilities: () => ({ nativePicker: false, pdf: false, reveal: false }),
    pick: async () => unsupported(),
    reveal: async () => unsupported(),
    remove: async () => unsupported(),
    openExternal: async (url) => open(safeExternal(url)),
    printPdf: async () => unsupported(),
  };
}
