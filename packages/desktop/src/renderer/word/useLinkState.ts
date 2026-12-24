import { useSyncExternalStore } from "react";
import type { Link } from "./link.js";
import type { LinkState } from "./linkState.js";

export const useLinkState = (link: Link): LinkState => useSyncExternalStore(link.state.subscribe, link.state.get);
