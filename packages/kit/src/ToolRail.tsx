import { Fragment, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { IconButton } from "./IconButton.js";
import { Menu } from "./Menu.js";
import type { MenuItem, ToolRailItem, ToolRailProps } from "./props.js";
import { useNarrow } from "./behaviour/media.js";
import { useRoving } from "./behaviour/roving.js";
import { say } from "./behaviour/say.js";
import "./ToolRail.css";

/**
 * The tools of a work, on one small pane of glass it draws itself. The page places it; what does
 * not fit in the room it is left goes into « More ». A `vertical` one lies down on a phone.
 */
export function ToolRail({ items, label, vertical = false, end, className, style }: ToolRailProps) {
  const narrow = useNarrow();
  const upright = vertical && !narrow;
  const room = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const { fits, whole } = useFit(room, pane, items, upright);
  useRoving(pane, { axis: upright ? "vertical" : "horizontal" });

  const rest = items.slice(fits);
  return (
    <div
      ref={room}
      className={["ct-rail", upright ? "ct-rail-upright" : "ct-rail-lying", vertical && narrow && "ct-rail-foot", className].filter(Boolean).join(" ")}
      style={style}
    >
      {/* Asks for the room of all the tools, so that they come back when it grows. */}
      <span aria-hidden="true" className="ct-rail-whole" style={upright ? { height: whole } : { width: whole }} />
      <div ref={pane} className="ct-rail-pane" role="toolbar" aria-label={label} aria-orientation={upright ? "vertical" : "horizontal"} data-anchor-edge="">
        {items.slice(0, fits).map(({ id, line, onPress, ...tool }, index) => (
          <Fragment key={id}>
            {line && index > 0 ? <span className="ct-rail-line" aria-hidden="true" /> : null}
            <IconButton {...tool} onPress={onPress} />
          </Fragment>
        ))}
        {rest.length ? (
          <Menu
            label={say("more")}
            side={upright ? "right-start" : narrow ? "top-end" : "bottom-end"}
            items={toMenu(rest)}
            trigger={({ ref, onPress, expanded }) => <IconButton ref={ref} icon="more" label={say("more")} expanded={expanded} onPress={onPress} />}
          />
        ) : null}
        {end ? <><span className="ct-rail-line" aria-hidden="true" /><span className="ct-rail-end">{end}</span></> : null}
      </div>
    </div>
  );
}

const toMenu = (items: ToolRailItem[]): MenuItem[] =>
  items.flatMap(({ id, icon, label, keys, pressed, why, onPress, line }, index): MenuItem[] => [
    ...(line && index > 0 ? [{ id: `${id}-line`, kind: "line" as const }] : []),
    { id, icon, label, keys, why, checked: pressed, onPress },
  ]);

/** The sides of the pane, a gap between two tools, and a line with its own margins. */
const EDGE = 8;
const GAP = 4;
const LINE = 9;

/** How many of the tools stand in `room` when a tool takes `tool`; « More » takes the place of one. */
export function fitTools(room: number, tool: number, lines: readonly boolean[], end: number): number {
  const lengths = lines.map((line, index) => tool + (index > 0 ? GAP + (line ? LINE + GAP : 0) : 0));
  const ends = EDGE + (end ? end + LINE + 2 * GAP : 0);
  if (ends + lengths.reduce((sum, one) => sum + one, 0) <= room) return lines.length;
  let left = room - ends - tool - GAP;
  const cut = lengths.findIndex((one) => (left -= one) < 0);
  return Math.max(0, cut);
}

function useFit(room: RefObject<HTMLElement | null>, pane: RefObject<HTMLElement | null>, items: ToolRailItem[], upright: boolean) {
  const [fit, setFit] = useState({ fits: items.length, whole: 0 });
  const lines = items.map((item) => (item.line ? "1" : "0")).join("");
  useLayoutEffect(() => {
    const measure = () => {
      const tool = pane.current?.querySelector("button");
      const outer = room.current?.getBoundingClientRect();
      const size = tool ? (upright ? tool.offsetHeight : tool.offsetWidth) : 0;
      if (!outer || !size) return;
      const last = pane.current?.querySelector<HTMLElement>(".ct-rail-end");
      const end = last ? (upright ? last.offsetHeight : last.offsetWidth) : 0;
      const flags = [...lines].map((flag) => flag === "1");
      const whole = EDGE + flags.length * (size + GAP) - GAP + flags.slice(1).filter(Boolean).length * (LINE + GAP) + (end ? end + LINE + 2 * GAP : 0);
      const seen = upright ? window.innerHeight - outer.top - EDGE : window.innerWidth - outer.left - EDGE;
      // Not yet asked for all its room: it is measured once more when it has it.
      const given = Math.min(Math.max(upright ? outer.height : outer.width, 0), seen);
      setFit((was) => {
        const fits = was.whole === whole ? fitTools(Math.ceil(given), size, flags, end) : flags.length;
        return was.fits === fits && was.whole === whole ? was : { fits, whole };
      });
    };
    measure();
    window.addEventListener("resize", measure);
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (room.current) watch?.observe(room.current);
    if (pane.current) watch?.observe(pane.current);
    return () => {
      window.removeEventListener("resize", measure);
      watch?.disconnect();
    };
  }, [room, pane, lines, upright, fit.whole]);
  return { fits: Math.min(fit.fits, items.length), whole: fit.whole };
}
