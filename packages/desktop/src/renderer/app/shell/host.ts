/** What the desktop window adds to the page. In a browser and on a phone there is none of it. */
interface HostWindow {
  cocoonHost?: {
    onCommand?: (act: (command: string) => void) => (() => void) | void;
    pathForFile?: (file: File) => string | null;
  };
}

const host = () => (window as unknown as HostWindow).cocoonHost;

export const inWindow = () => !!host();

export function onHostCommand(act: (command: string) => void): () => void {
  const stop = host()?.onCommand?.(act);
  return typeof stop === "function" ? stop : () => undefined;
}

/** Empty for what was never a file on this computer: an image dragged from a page. */
export function pathOf(file: File): string {
  try {
    return host()?.pathForFile?.(file) ?? "";
  } catch {
    return "";
  }
}

/** The traffic lights of macOS stand in our own bar. */
export function markWindow(search = window.location.search): void {
  if (new URLSearchParams(search).get("window") === "mac") document.documentElement.dataset.window = "mac";
}
