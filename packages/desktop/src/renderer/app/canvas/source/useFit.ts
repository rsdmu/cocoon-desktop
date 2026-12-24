import { useCallback, useEffect, useRef, useState } from "react";
import { ZOOM_MAX, ZOOM_MIN, useZoom } from "../context.js";

/** Less than this is a rounding, not a choice of the person. */
const SAME = 0.011;

export interface Fit {
  scale: number;
  fitted: boolean;
  fit: () => void;
}

/**
 * The scale of a sheet: the zoom of the frame, or the width of the room. A sheet wider than the
 * room starts fitted, and stays so when the room changes, until the person zooms.
 */
export function useFit(natural: number, room: number): Fit {
  const { zoom, setZoom } = useZoom();
  const [fitted, setFitted] = useState(false);
  const touched = useRef(false);
  const told = useRef(zoom);
  const last = useRef(zoom);
  const whole = natural > 0 && room > 0 ? Math.min(ZOOM_MAX, room / natural) : 1;

  useEffect(() => {
    if (!touched.current && natural > 0 && room > 0 && whole < last.current) setFitted(true);
  }, [natural, room, whole]);

  useEffect(() => {
    if (Math.abs(zoom - last.current) < SAME) return;
    last.current = zoom;
    if (Math.abs(zoom - told.current) < SAME) return;
    touched.current = true;
    setFitted(false);
  }, [zoom]);

  useEffect(() => {
    if (!fitted) return;
    const shown = Math.max(ZOOM_MIN, Math.round(whole * 100) / 100);
    told.current = shown;
    if (Math.abs(shown - last.current) >= SAME) setZoom(shown);
  }, [fitted, whole, setZoom]);

  const fit = useCallback(() => {
    touched.current = true;
    setFitted(true);
  }, []);

  return { scale: fitted ? whole : zoom, fitted, fit };
}
