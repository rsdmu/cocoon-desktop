import { useCallback, useEffect, useRef } from "react";
import { readSourceRef, type CanvasDoc, type Citation } from "@cocoon/shared";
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

/** Long enough for a document that comes back on the page. */
const SETTLED_MS = 3000;

/**
 * Opens what an answer quotes, and goes there once its editor stands. The page may hold no document yet.
 * One press at a time: an opening that ends late would put its document over the one pressed after it.
 */
export function useCitations(sessionId: string): void {
  const t = useT(canvasWords);
  const say = useSay();
  const turn = useRef(0);
  const last = useRef<Promise<void> | null>(null);
  /** What the presses still under way have opened: the list of documents may not say it yet. Forgotten with them, for one can close it after. */
  const fresh = useRef(new Map<string, CanvasDoc>());

  const open = useCallback(
    async (citation: Citation, before: Promise<void> | null) => {
      const mine = ++turn.current;
      const source = readSourceRef(citation.sourcePath);
      const key = `${sessionId} ${citation.sourcePath}`;
      const words = () => void toast({ text: `« ${citation.excerpt} »` });
      // A mail or a page of a connection has no place here: its words are the source.
      if (source.kind === "item") return words();
      const heldNow = () => {
        const { details, docs: known } = getState();
        return details[sessionId]?.docs.find((one) => {
          if (source.kind === "file") return one.sourcePath === source.path || known[one.id]?.savedPath === source.path;
          return one.id === (source.kind === "upload" ? opened.get(key) : source.id);
        });
      };
      const inSight = getState().docs[heldNow()?.id ?? ""];
      if (inSight && standing === inSight.id) {
        tell("reveal", { docId: inSight.id, ...placeOfCitation(citation, inSight) });
        if (!before) return;
      }
      await before;
      // Another source was pressed meanwhile: the last one wins.
      if (mine !== turn.current) return;
      const { app, details, docs: known } = getState();
      if (!app || !details[sessionId]) return;
      const held = heldNow();
      const justOpened = fresh.current.get(key);
      // A document closed since has no way back: its words are shown instead.
      // Nor has a file of the computer, seen from a phone.
      const away = app.me.kind === "phone" && (source.kind === "file" || app.me.scope.docId !== null);
      if (!held && !justOpened && (source.kind === "doc" || away)) return words();
      try {
        const from = source.kind === "file" ? { path: source.path } : { uploadId: source.id };
        const doc = held ? (known[held.id] ?? (await client().doc(held.id))) : (justOpened ?? (await client().openDoc(sessionId, from)));
        opened.set(key, doc.id);
        fresh.current.set(key, doc);
        if (mine !== turn.current) return;
        const place = placeOfCitation(citation, doc);
        if (!before && standing === doc.id) return void tell("reveal", { docId: doc.id, ...place });
        places.set(doc.id, place);
        // After another press, what this window knows of the active document may be late.
        if (before || getState().details[sessionId]?.activeDocId !== doc.id) await client().patchSession(sessionId, { activeDocId: doc.id });
        if (before && standing === doc.id) tell("reveal", { docId: doc.id, ...place });
        window.setTimeout(() => { if (places.get(doc.id) === place && standing === doc.id) places.delete(doc.id); }, SETTLED_MS);
      } catch (error) {
        if (mine === turn.current) toast({ text: error instanceof ClientError ? say(error.words) : t("sourceFailed"), tone: "danger" });
      }
    },
    [sessionId, say, t],
  );
  /** « Review », « Open »: a document of this request that is not on the page comes on it, at that place. */
  const show = useCallback(
    async ({ docId, ...place }: Place & { docId: string }, before: Promise<void> | null) => {
      const mine = ++turn.current;
      await before;
      if (mine !== turn.current) return;
      if (place.blockId || place.range || place.slideId || place.page) places.set(docId, place);
      try {
        await client().patchSession(sessionId, { activeDocId: docId });
      } catch (error) {
        places.delete(docId);
        toast({ text: error instanceof ClientError ? say(error.words) : t("sourceFailed"), tone: "danger" });
      }
    },
    [sessionId, say, t],
  );

  const after = useCallback((act: (before: Promise<void> | null) => Promise<void>) => {
    const run = act(last.current).finally(() => {
      if (last.current !== run) return;
      last.current = null;
      fresh.current.clear();
    });
    last.current = run;
  }, []);
  useEffect(
    () => hear("reveal", (to) => {
      const now = getState().details[sessionId];
      // The editor on the page answers for its own document.
      if (!now || to.docId === standing || to.docId === now.activeDocId || !now.docs.some((one) => one.id === to.docId)) return;
      after((before) => show(to, before));
    }),
    [after, show, sessionId],
  );
  useEffect(
    () => hear("citation", ({ sessionId: asked, citation }) => {
      if (asked !== sessionId) return;
      after((before) => open(citation, before));
    }),
    [after, open, sessionId],
  );
}
