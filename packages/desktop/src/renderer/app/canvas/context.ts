import { createContext, useContext } from "react";

/**
 * What the frame gives to the editor it holds.
 *
 * Room: the editor fills the canvas and scrolls under the glass. It keeps its work clear of what
 * floats with `padding: var(--cv-room-top) var(--cv-room-right) var(--cv-room-bottom) var(--cv-room-left)`.
 * Inside an editor these four already count the frame's own panes (name, acts, rail, zoom, review)
 * and the conversation of the shell; the editor adds only its own margins.
 */
export interface Zoom {
  /** 1 is the real size. */
  zoom: number;
  setZoom: (zoom: number) => void;
}

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;

export const RailSlotContext = createContext<HTMLElement | null>(null);
export const ZoomContext = createContext<Zoom>({ zoom: 1, setZoom: () => undefined });

/** Where the tool rail goes, by `createPortal`: at the left, or lying at the foot of a phone. Null until it is there. */
export function useRailSlot(): HTMLElement | null {
  return useContext(RailSlotContext);
}

export function useZoom(): Zoom {
  return useContext(ZoomContext);
}
