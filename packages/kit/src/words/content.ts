import { words } from "../words.js";

/** What the content parts of the kit say by themselves: the state of a step, read out. */
export const kitContentWords = words({
  en: {
    waiting: "Waiting",
    running: "In progress",
    done: "Done",
    failed: "Failed",
    step: "Step {n} of {of}: {label}",
    allDone: "All {of} steps are done",
  },
  fr: {
    waiting: "En attente",
    running: "En cours",
    done: "Terminé",
    failed: "Échec",
    step: "Étape {n} sur {of} : {label}",
    allDone: "Les {of} étapes sont terminées",
  },
});
