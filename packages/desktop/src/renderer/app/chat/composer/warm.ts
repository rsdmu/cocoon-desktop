import { client } from "../../../client/store.js";
import { getState } from "../../../client/state.js";

const AGAIN_MS = 60_000;
let last = -AGAIN_MS;

/** At the first letter: the assistant gets ready while one writes. Only from this computer, and nothing is said if it cannot. */
export function warm(): void {
  const app = getState().app;
  if (!app?.model.ready || app.me.kind === "phone" || app.me.kind === "word") return;
  const now = performance.now();
  if (now - last < AGAIN_MS) return;
  last = now;
  client().warmModel().catch(() => undefined);
}
