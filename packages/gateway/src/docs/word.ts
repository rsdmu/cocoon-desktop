import { GatewayError, type DocsPort } from "../ports.js";
import { fileTitle, mergeWord } from "./content.js";
import type { Edits } from "./edits.js";
import type { Make } from "./maker.js";
import { toCanvas } from "./record.js";
import { PERSON, type Records } from "./records.js";
import { safeName } from "./uploads.js";
import { checkContent } from "./validate.js";
import { canonical } from "./view.js";
import { LABELS, WORDS } from "./words.js";

/** The document open in Word, sent again by its pane each time it changes there. */
export function createWordSync({ find, store, tell }: Records, { commit }: Edits, make: Make): Pick<DocsPort, "fromWord"> {
  return {
    fromWord({ sessionId, title, content, docId }) {
      checkContent(content);
      if (content.kind !== "text" || typeof title !== "string") throw new GatewayError("bad_request", WORDS.badRequest);
      const name = fileTitle(safeName(title));
      const record = docId ? find(docId) : null;
      if (!record || record.sessionId !== sessionId || record.origin !== "word" || record.closed) {
        return make(sessionId, { content, title: title.trim() ? name : null, origin: "word", label: LABELS.opened, by: PERSON, saved: true });
      }
      const merged = mergeWord(record.present.content, content);
      if (canonical(merged) === canonical(record.present.content)) {
        // Word caught up with what was accepted here: there is nothing left to write in it.
        if (record.savedRevision !== record.revision) {
          record.savedRevision = record.revision;
          store(record);
          return tell(record, PERSON);
        }
        return toCanvas(record);
      }
      record.savedRevision = record.revision + 1;
      return commit(record, { ...record.present, content: merged }, PERSON, { label: LABELS.word, key: "word" });
    },
  };
}
