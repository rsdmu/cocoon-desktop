import type { DeviceScope } from "@cocoon/shared";
import type { DevicesPort } from "../ports.js";

/** What a device may reach. */

export const FULL: DeviceScope = { sessionId: null, docId: null, canEdit: true, canApprove: true };

/** Of a device that waits: an empty conversation id is nobody's, so it opens nothing. */
export const NOTHING: DeviceScope = { sessionId: "", docId: null, canEdit: false, canApprove: false };

/** A phone has one conversation, sometimes one document, and never the last word. */
export const phoneScope = (sessionId: string, docId: string | null): DeviceScope => ({
  sessionId,
  docId,
  canEdit: true,
  canApprove: false,
  memory: true,
});

export const allows: DevicesPort["allows"] = (scope, target) => {
  if (scope.sessionId === NOTHING.sessionId) return false;
  if (target.write && !scope.canEdit) return false;
  if (target.approve && !scope.canApprove) return false;
  if (scope.sessionId === null) return !target.admin || scope.canApprove;
  if (target.admin) return false;
  // One conversation: the target must say where it is, and say it right.
  if (target.sessionId !== undefined && target.sessionId !== scope.sessionId) return false;
  if (target.docId !== undefined && scope.docId !== null) return target.docId === scope.docId;
  return target.sessionId === scope.sessionId;
};
