import type { Bilingual, DocKind, DocOp, LocaleCode } from "@cocoon/shared";

/** Every sentence of the documents service, in both languages. « » take narrow no-break spaces. */
export const WORDS = {
  docMissing: { en: "This document is gone.", fr: "Ce document n’existe plus." },
  uploadMissing: { en: "Add this file again.", fr: "Ajoutez ce fichier de nouveau." },
  uploadEmpty: { en: "This file is empty.", fr: "Ce fichier est vide." },
  uploadLarge: { en: "Choose a file under 200 MB.", fr: "Choisissez un fichier de moins de 200 Mo." },
  stale: {
    en: "The document changed. Here is its latest version.",
    fr: "Le document a changé. Voici sa dernière version.",
  },
  badChange: { en: "This change does not fit the document.", fr: "Cette modification ne convient pas au document." },
  badRequest: { en: "This request is not complete.", fr: "Cette demande est incomplète." },
  readOnly: { en: "This document is view only.", fr: "Ce document est en lecture seule." },
  staleChange: {
    en: "The text changed. Ask Cocoon again.",
    fr: "Le texte a changé. Redemandez à Cocoon.",
  },
  waitingChange: {
    en: "Accept the change before this one first.",
    fr: "Acceptez d’abord la modification précédente.",
  },
  setMissing: { en: "This change is gone.", fr: "Cette modification n’existe plus." },
  versionMissing: { en: "This version is gone.", fr: "Cette version n’existe plus." },
  fileChanged: {
    en: "Another program changed this file. Save a copy, or open it again.",
    fr: "Un autre programme a modifié ce fichier. Enregistrez une copie ou rouvrez-le.",
  },
  notSource: { en: "This document has no original.", fr: "Ce document n’a pas d’original." },
  notImage: {
    en: "Choose a PNG, JPEG, GIF or WebP image.",
    fr: "Choisissez une image PNG, JPEG, GIF ou WebP.",
  },
  notOnDisk: {
    en: "The disk does not take your last changes. Free some space and keep Cocoon open: it tries again by itself.",
    fr: "Le disque n’accepte pas vos dernières modifications. Libérez de l’espace et gardez Cocoon ouvert : il réessaie de lui-même.",
  },
  assetMissing: { en: "This image is gone.", fr: "Cette image n’existe plus." },
} satisfies Record<string, Bilingual>;

export const LABELS = {
  opened: { en: "As opened", fr: "À l’ouverture" },
  started: { en: "Started", fr: "Début" },
  word: { en: "Updated from Word", fr: "Mis à jour depuis Word" },
  restored: { en: "Previous version restored", fr: "Version précédente rétablie" },
  several: { en: "Several changes", fr: "Plusieurs modifications" },
} satisfies Record<string, Bilingual>;

const OP_LABELS: Record<DocOp["op"], Bilingual> = {
  set_title: { en: "Title changed", fr: "Titre modifié" },
  replace_block: { en: "Text changed", fr: "Texte modifié" },
  insert_block: { en: "Text added", fr: "Texte ajouté" },
  delete_block: { en: "Text removed", fr: "Texte supprimé" },
  move_block: { en: "Text moved", fr: "Texte déplacé" },
  set_table_cells: { en: "Cells changed", fr: "Cellules modifiées" },
  set_fields: { en: "Form filled in", fr: "Formulaire rempli" },
  set_cells: { en: "Cells changed", fr: "Cellules modifiées" },
  insert_rows: { en: "Rows added", fr: "Lignes ajoutées" },
  delete_rows: { en: "Rows removed", fr: "Lignes supprimées" },
  insert_cols: { en: "Columns added", fr: "Colonnes ajoutées" },
  delete_cols: { en: "Columns removed", fr: "Colonnes supprimées" },
  add_sheet: { en: "Sheet added", fr: "Feuille ajoutée" },
  rename_sheet: { en: "Sheet renamed", fr: "Feuille renommée" },
  delete_sheet: { en: "Sheet removed", fr: "Feuille supprimée" },
  set_charts: { en: "Charts changed", fr: "Graphiques modifiés" },
  replace_slide: { en: "Slide changed", fr: "Diapositive modifiée" },
  insert_slide: { en: "Slide added", fr: "Diapositive ajoutée" },
  delete_slide: { en: "Slide removed", fr: "Diapositive supprimée" },
  move_slide: { en: "Slide moved", fr: "Diapositive déplacée" },
  set_email: { en: "Email details changed", fr: "Détails du courriel modifiés" },
};

export function labelOf(ops: DocOp[]): Bilingual {
  const first = ops[0];
  return first && ops.every((o) => o.op === first.op) ? OP_LABELS[first.op] : LABELS.several;
}

export function acceptedLabel(count: number): Bilingual {
  return count === 1
    ? { en: "Change accepted", fr: "Modification acceptée" }
    : { en: `${count} changes accepted`, fr: `${count} modifications acceptées` };
}

export function refusedLabel(count: number): Bilingual {
  return count === 1
    ? { en: "Change refused", fr: "Modification refusée" }
    : { en: `${count} changes refused`, fr: `${count} modifications refusées` };
}

export function fileLabel(name: string): Bilingual {
  return { en: `${name}, before it was replaced`, fr: `${name}, avant son remplacement` };
}

const UNTITLED: Record<DocKind, Bilingual> = {
  text: { en: "Untitled document", fr: "Document sans titre" },
  sheet: { en: "Untitled spreadsheet", fr: "Feuille de calcul sans titre" },
  slides: { en: "Untitled slides", fr: "Présentation sans titre" },
  email: { en: "New email", fr: "Nouveau courriel" },
  source: { en: "Document", fr: "Document" },
};

export const untitled = (kind: DocKind, locale: LocaleCode): string => UNTITLED[kind][locale];
