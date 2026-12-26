import { useCallback, useEffect, useRef } from "react";
import { readSourceRef, type Citation } from "@cocoon/shared";
import { toast } from "@cocoon/kit";
import { client } from "../../client/store.js";
import { getState } from "../../client/state.js";
import { ClientError } from "../../client/types.js";
import { canvasWords } from "../../i18n/canvas.js";
import { useSay, useT } from "../../i18n/index.js";
import { hear, tell } from "../areas.js";
import { placeOfCitation, type Place } from "./work.js";

/** Where to go in a document whose editor does not stand yet, and the one that stands. */
const places = new Map<string, Place>();
let standing: string | null = null;
/** An upload has no name of its own once opened: a second press goes to the same document. */
const opened = new Map<string, string>();

export function stands(docId: string): Place | undefined {
  standing = docId;
  const place = places.get(docId);
  places.delete(docId);
  return place;
}
export const standsNoMore = (): void => void (standing = null);

/** Opens what an answer quotes, and goes there once its editor stands. The page may hold no document yet. */
export function useCitations(sessionId: string): void {
  const t = useT(canvasWords);
  const say = useSay();
  const turn = useRef(0);

  const open = useCallback(
    async (citation: Citation) => {
      const mine = ++turn.current;
      const { app, details, docs: known } = getState();
      const now = details[sessionId];
      if (!app || !now) return;
      const source = readSourceRef(citation.sourcePath);
      const words = () => toast({ text: `« ${citation.excerpt} »` });
      // A mail or a page of a connection has no place here: its words are the source.
      if (source.kind === "item") return words();
      const held = now.docs.find((one) => {
        if (source.kind === "file") return one.sourcePath === source.path || known[one.id]?.savedPath === source.path;
        return one.id === (source.kind === "upload" ? opened.get(source.id) : source.id);
      });
      // A document closed since has no way back: its words are shown instead.
      // Nor has a file of the computer, seen from a phone.
      const away = app.me.kind === "phone" && (source.kind === "file" || app.me.scope.docId !== null);
      if (!held && (source.kind === "doc" || away)) return words();
      try {
        const from = source.kind === "file" ? { path: source.path } : { uploadId: source.id };
        const doc = held ? (known[held.id] ?? (await client().doc(held.id))) : await client().openDoc(now.id, from);
        if (source.kind === "upload") opened.set(source.id, doc.id);
        // Another source was pressed meanwhile: the last one wins.
        if (mine !== turn.current) return;
        const place = placeOfCitation(citation, doc);
        if (standing === doc.id) return tell("reveal", { docId: doc.id, ...place });
        places.set(doc.id, place);
        if (getState().details[now.id]?.activeDocId !== doc.id) await client().patchSession(now.id, { activeDocId: doc.id });
      } catch (error) {
        toast({ text: error instanceof ClientError ? say(error.words) : t("sourceFailed"), tone: "danger" });
      }
    },
    [sessionId, say, t],
  );
  useEffect(
    () => hear("citation", ({ sessionId: asked, citation }) => {
      if (asked === sessionId) void open(citation);
    }),
    [open, sessionId],
  );
}
