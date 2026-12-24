import type { Both } from "../types.js";

/** What Cocoon says it does, in calm words. */
export const SAY = {
  reading: { en: "Reading your documents", fr: "Lecture de vos documents" },
  choosing: { en: "Finding the right passages", fr: "Recherche des bons passages" },
  writing: { en: "Writing", fr: "Rédaction" },
  answering: { en: "Writing the answer", fr: "Rédaction de la réponse" },
  questions: { en: "Listing the questions to answer", fr: "Relevé des questions à traiter" },
  translating: { en: "Translating sentence by sentence", fr: "Traduction phrase par phrase" },
  smoothing: { en: "Reading the translation again", fr: "Relecture de la traduction" },
  extracting: { en: "Finding decisions, people and dates", fr: "Relevé des décisions, des personnes et des dates" },
  outline: { en: "Making the outline", fr: "Préparation du plan" },
  formulas: { en: "Writing the formulas", fr: "Écriture des formules" },
  checking: { en: "Checking figures, dates and names", fr: "Vérification des chiffres, des dates et des noms" },
} satisfies Record<string, Both>;

export const part = (n: number, of: number): Both => ({ en: `Writing part ${n} of ${of}`, fr: `Rédaction, partie ${n} sur ${of}` });

export const NOTE = {
  notFound: { en: "The documents do not say.", fr: "Les documents ne le précisent pas." },
  toConfirm: { en: "Some answers are marked [to confirm]: your notes do not give them.", fr: "Des réponses portent la mention [à confirmer] : vos notes ne les donnent pas." },
  noFormula: { en: "No formula could be made safely. Say which column and which rows to use.", fr: "Aucune formule sûre n’a pu être faite. Précisez la colonne et les lignes à utiliser." },
  refused: { en: "Some formulas were left out: they pointed outside the sheet.", fr: "Certaines formules ont été écartées : elles renvoyaient hors de la feuille." },
  nothing: { en: "There is no text to work on. Attach one or paste it.", fr: "Il n’y a aucun texte à traiter. Joignez-en un ou collez-le." },
} satisfies Record<string, Both>;
