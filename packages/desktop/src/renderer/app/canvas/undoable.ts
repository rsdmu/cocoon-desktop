import type { CanvasDoc } from "@cocoon/shared";
import { toast, type ToastInput } from "@cocoon/kit";
import { actions, untilChanged } from "../../client/store.js";

/** Tells what was done to a work, with « Undo » beside it for as long as it takes back that and nothing else. `steps`: how many it was. */
export function toastUndoable(doc: CanvasDoc, label: string, told: Omit<ToastInput, "act">, steps = 1): void {
  let leave = (): void => undefined;
  const last = untilChanged(doc, () => leave());
  const undo = async (): Promise<void> => {
    try {
      for (let n = 0; n < steps; n += 1) await actions.undo(doc.id);
    } catch {
      // The store said why.
    }
  };
  leave = toast({ ...told, act: last ? { label, onPress: () => void undo() } : undefined, stay: last ? told.stay : false });
}
