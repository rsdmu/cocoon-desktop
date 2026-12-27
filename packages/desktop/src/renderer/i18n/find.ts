import { words } from "./index.js";

/** Find and replace, in a work one writes. The words of the search itself are those of the sources. */
export const findWords = words({
  en: {
    menu: "Find and replace",
    menuRead: "Find",
    by: "Replace with",
    one: "Replace",
    all: "Replace all",
    calculated: "This one is calculated. Change what it is calculated from.",
    decide: "Accept or reject the changes first",
    doneOne: "1 replaced",
    done: "{n} replaced",
    doneNone: "Nothing replaced",
    leftOne: "{done}. 1 calculated cell kept.",
    left: "{done}. {n} calculated cells kept.",
    undo: "Undo",
  },
  fr: {
    menu: "Chercher et remplacer",
    menuRead: "Chercher",
    by: "Remplacer par",
    one: "Remplacer",
    all: "Tout remplacer",
    calculated: "Ce résultat est calculé. Changez ce qui sert au calcul.",
    decide: "Acceptez ou refusez d’abord les changements",
    doneOne: "1 remplacé",
    done: "{n} remplacés",
    doneNone: "Rien n’a été remplacé",
    leftOne: "{done}. 1 cellule calculée gardée.",
    left: "{done}. {n} cellules calculées gardées.",
    undo: "Annuler",
  },
});
