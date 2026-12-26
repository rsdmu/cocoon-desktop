import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import type { CanvasDoc, ChangeSet, FormField } from "@cocoon/shared";
import { actions } from "../../../client/store.js";
import { hear } from "../../areas.js";
import { useChosen } from "../chosen.js";
import { isOpen } from "../work.js";
import type { ViewHandle } from "./PdfView.js";

/** What would come in a field, and the change that brings it. */
export interface Comes { id: string; value: string }

export interface Form {
  fields: FormField[];
  /** By field. Of two for one, the chosen one is drawn. */
  comes: Map<string, Comes>;
  chosen: string | null;
  /** The field that takes the focus as soon as its page is drawn. */
  wanted: string | null;
  onWanted: () => void;
  /** `step`: a tick, a choice: one act, that « Undo » takes back alone. */
  write: (field: FormField, value: string, step?: boolean) => void;
  /** To the field after this one, or before it. False where there is none. */
  step: (field: FormField, by: 1 | -1) => boolean;
}

const NONE: FormField[] = [];

function comesIn(sets: ChangeSet[], chosen: string | null): Map<string, Comes> {
  const out = new Map<string, Comes>();
  for (const { op, id, status } of sets.flatMap((set) => set.changes)) {
    if (op.op !== "set_fields" || status !== "pending") continue;
    for (const one of op.fields) if (!out.has(one.id) || id === chosen) out.set(one.id, { id, value: one.value });
  }
  return out;
}

/** The fields of a PDF: what they hold, what is proposed, and the way from one to the next, over the pages not drawn yet. */
export function useForm(doc: CanvasDoc, sets: ChangeSet[], ready: boolean, view: RefObject<ViewHandle | null>, toSheet: () => void): Form {
  const fields = (doc.content.kind === "source" && doc.content.fields) || NONE;
  const chosen = useChosen();
  const [asked, setAsked] = useState<{ id: string; focus: boolean } | null>(null);
  const docId = doc.id;
  const comes = useMemo(() => comesIn(sets, chosen), [sets, chosen]);

  useEffect(
    () => hear("reveal", (place) => {
      if (place.docId !== docId || !place.field) return;
      toSheet();
      setAsked({ id: place.field, focus: false });
    }),
    [docId, toSheet],
  );

  useEffect(() => {
    if (!asked || !ready) return;
    const field = fields.find((one) => one.id === asked.id);
    if (field) view.current?.goTo(field.page, field.box);
    if (!field || !asked.focus) setAsked(null);
    // Only when it is asked: what is written later moves nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, ready]);

  const step = useCallback((field: FormField, by: 1 | -1) => {
    const open = fields.filter(isOpen);
    const next = open[open.findIndex((one) => one.id === field.id) + by];
    if (next) setAsked({ id: next.id, focus: true });
    return next !== undefined;
  }, [fields]);
  const write = useCallback((field: FormField, value: string, alone = false) => {
    void actions.edit(docId, [{ op: "set_fields", fields: [{ id: field.id, value }] }], { step: alone }).catch(() => undefined);
  }, [docId]);
  const onWanted = useCallback(() => setAsked(null), []);

  return { fields, comes, chosen, wanted: asked?.focus ? asked.id : null, onWanted, write, step };
}
