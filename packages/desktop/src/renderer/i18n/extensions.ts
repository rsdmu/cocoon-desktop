import { words } from "./index.js";

/** What every kind of extension says the same way: the shelf, and what one may do. */
export const extensionWords = words({
  en: {
    search: "Search",
    nothing: "No result for “{query}”",
    reads: "Reads when you ask",
    asks: "Asks first",
    details: "Details",
    remote: "Reaches {hosts}",
  },
  fr: {
    search: "Chercher",
    nothing: "Aucun résultat pour « {query} »",
    reads: "Lit quand vous le demandez",
    asks: "Demande d’abord",
    details: "Détails",
    remote: "Joint {hosts}",
  },
});
