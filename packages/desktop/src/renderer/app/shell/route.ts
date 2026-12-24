import { useSyncExternalStore } from "react";
import { readRoute, type Route } from "../areas.js";

let hash: string | null = null;
let route: Route = { page: "home" };

/** The same object until the address changes, as an external store wants it. */
function current(): Route {
  if (hash !== window.location.hash) {
    hash = window.location.hash;
    try {
      route = readRoute(hash);
    } catch {
      // An address typed by hand with a broken escape.
      route = { page: "home" };
    }
  }
  return route;
}

function listen(act: () => void): () => void {
  window.addEventListener("hashchange", act);
  return () => window.removeEventListener("hashchange", act);
}

export function useRoute(): Route {
  return useSyncExternalStore(listen, current);
}
