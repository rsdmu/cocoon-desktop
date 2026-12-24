import { useEffect, useImperativeHandle, type Ref } from "react";
import type { PageSize } from "./layout.js";
import type { ViewHandle } from "./PdfView.js";
import { useFit } from "./useFit.js";
import { useRoom } from "./useRoom.js";

export interface ImageViewProps {
  url: string;
  size: PageSize;
  /** In degrees: 0, 90, 180 or 270. */
  turned: number;
  label: string;
  edge: boolean;
  onFitted: (fitted: boolean) => void;
  ref: Ref<ViewHandle>;
}

/** A scan or a photo, on the same column as the pages of a PDF. */
export function ImageView({ url, size, turned, label, edge, onFitted, ref }: ImageViewProps) {
  const { scroller, room } = useRoom();
  const lying = turned % 180 !== 0;
  const wide = lying ? size.height : size.width;
  const high = lying ? size.width : size.height;
  const { scale, fitted, fit } = useFit(wide, room.width);
  useEffect(() => onFitted(fitted), [fitted, onFitted]);
  useImperativeHandle(ref, () => ({ fit, goTo: () => { if (scroller.current) scroller.current.scrollTop = 0; } }), [fit, scroller]);

  const width = Math.round(wide * scale);
  const height = Math.round(high * scale);
  return (
    <div ref={scroller} className="cv-src-scroll" tabIndex={0} role="group" aria-label={label}>
      <div className="cv-src-column" style={{ width: Math.max(width, room.width), height }}>
        {room.width > 0 && (
          <div className="cv-src-sheet light" data-edge={edge || undefined} style={{ top: 0, left: Math.max(0, Math.round((room.width - width) / 2)), width, height }}>
            <img
              src={url}
              alt={label}
              draggable={false}
              style={{ width: Math.round(size.width * scale), height: Math.round(size.height * scale), transform: `translate(-50%, -50%) rotate(${turned}deg)` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
