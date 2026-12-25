import type { Device, DeviceScope } from "@cocoon/shared";
import { Icon, type IconName } from "@cocoon/kit";
import { useStore } from "../../client/store.js";
import { useT } from "../../i18n/index.js";
import { devicesWords } from "../../i18n/devices.js";
import { nameOf } from "../names.js";
import { docOf, qrPath } from "./format.js";

export const kindIcon: Record<Device["kind"], IconName> = { desktop: "computer", browser: "globe", word: "word", phone: "phone" };

export const question = { desktop: "askDesktop", browser: "askBrowser", word: "askWord", phone: "askPhone" } as const;

/** Dark on white by day and by night: a camera needs it, with four free cells round it. */
export function Qr({ cells, label }: { cells: boolean[][]; label: string }) {
  const side = cells.length + 8;
  return (
    <svg className="dv-qr" viewBox={`-4 -4 ${side} ${side}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect className="dv-qr-ground" x="-4" y="-4" width={side} height={side} />
      <path className="dv-qr-cells" d={qrPath(cells)} />
    </svg>
  );
}

/** The four digits, one by one for the eye and for a screen reader. */
export function Code({ code }: { code: string }) {
  const t = useT(devicesWords);
  const digits = [...code];
  return (
    <p className="dv-code" role="img" aria-label={t("askCode", { code: digits.join(" ") })}>
      {digits.map((digit, at) => (
        <span key={at} aria-hidden="true">{digit}</span>
      ))}
    </p>
  );
}

/** What a device may do, and what it may not, each with its sign and its words. */
export function Reach({ scope }: { scope: DeviceScope }) {
  const t = useT(devicesWords);
  const session = useStore((s) => s.app?.sessions.find((one) => one.id === scope.sessionId));
  const doc = docOf(session, scope.docId);
  const lines: Array<{ yes: boolean; text: string }> = [
    { yes: true, text: scope.sessionId ? (session ? t("canSeeOne", { title: nameOf(session, t("untitled")) }) : t("goneSession")) : t("canSeeAll") },
  ];
  if (doc) lines.push({ yes: true, text: t(scope.canEdit ? "canDoc" : "canReadDoc", { name: doc.title }) });
  else if (scope.canEdit) lines.push({ yes: true, text: t(scope.sessionId ? "canDocs" : "canDocsAll") });
  lines.push({ yes: scope.canApprove, text: t(scope.canApprove ? "canApprove" : "cannotApprove") });
  return (
    <ul className="dv-reach">
      {lines.map((line) => (
        <li key={line.text}>
          <Icon name={line.yes ? "check" : "close"} />
          <span>{line.text}</span>
        </li>
      ))}
    </ul>
  );
}
