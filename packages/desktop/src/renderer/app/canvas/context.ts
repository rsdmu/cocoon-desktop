import { createContext, useContext } from "react";

/**
 * What the frame gives to the editor it holds.
 *
 * Room: the editor fills it and scrolls in it, with the air of `--cv-room-top`, `-right`, `-bottom`
 * and `-left` round its work; it adds only its own margins.
 */
export interface Zoom {
  /** 1 is the real size. */
  zoom: number;
  setZoom: (zoom: number) => void;
}

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
/** A slide is as wide as its room, however small: on a phone its words need more than twice that. */
export const SLIDE_ZOOM_MAX = 4;

export const RailSlotContext = createContext<HTMLElement | null>(null);
export const ZoomContext = createContext<Zoom>({ zoom: 1, setZoom: () => undefined });

/** Where the tools of a text go, by `createPortal`: in the bar, or under the document on a phone. Null until it is there. */
export function useRailSlot(): HTMLElement | null {
  return useContext(RailSlotContext);
}

export function useZoom(): Zoom {
  return useContext(ZoomContext);
}
